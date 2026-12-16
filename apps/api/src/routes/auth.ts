import { Router, type NextFunction, type Request, type Response } from "express";
import type { ApiConfig } from "@taskforge/config";
import { ApiKeyModel, AuditLogModel, UserModel } from "@taskforge/db";
import { createApiKeySchema, loginSchema, registerUserSchema } from "@taskforge/shared";
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import { generateApiKey, hashPassword, signJwt, verifyPassword } from "../security/crypto.js";
import { HttpError, isValidObjectId } from "../utils/serializers.js";

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    void fn(req, res, next).catch(next);
  };
}

export function createAuthRouter(config: ApiConfig): Router {
  const router = Router();

  router.post(
    "/auth/register",
    asyncHandler(async (req, res) => {
      const input = registerUserSchema.parse(req.body);
      const authReq = req as AuthenticatedRequest;

      if (!config.ALLOW_PUBLIC_REGISTRATION && authReq.auth?.role !== "ADMIN") {
        const userCount = await UserModel.countDocuments();
        if (userCount > 0) {
          throw new HttpError(
            403,
            "REGISTRATION_DISABLED",
            "Public self-registration is disabled; contact an administrator",
          );
        }
      }

      const existing = await UserModel.findOne({ email: input.email.toLowerCase() });
      if (existing) {
        throw new HttpError(409, "EMAIL_EXISTS", "An account with this email already exists");
      }

      // Allow ADMIN registration only for the very first user or when requested by an existing ADMIN
      let assignedRole = input.role;
      if (assignedRole === "ADMIN") {
        const adminCount = await UserModel.countDocuments({ role: "ADMIN" });
        if (adminCount > 0 && authReq.auth?.role !== "ADMIN") {
          assignedRole = "DEVELOPER";
        }
      }

      const passwordHash = await hashPassword(input.password);
      const user = await UserModel.create({
        email: input.email.toLowerCase(),
        name: input.name,
        passwordHash,
        role: assignedRole,
        isActive: true,
      });

      await AuditLogModel.create({
        actorUserId: user._id,
        action: "USER_REGISTERED",
        resourceType: "User",
        resourceId: user._id.toString(),
        requestId: authReq.id,
        metadata: { email: user.email, role: user.role },
      });

      const token = signJwt(
        { sub: user._id.toString(), email: user.email, role: user.role },
        config.JWT_SECRET,
      );

      return res.status(201).json({
        token,
        user: {
          id: user._id.toString(),
          email: user.email,
          name: user.name,
          role: user.role,
        },
      });
    }),
  );

  router.post(
    "/auth/login",
    asyncHandler(async (req, res) => {
      const input = loginSchema.parse(req.body);
      const authReq = req as AuthenticatedRequest;

      const user = await UserModel.findOne({ email: input.email.toLowerCase() });
      if (!user || !user.isActive) {
        throw new HttpError(401, "INVALID_CREDENTIALS", "Invalid email or password");
      }

      const valid = await verifyPassword(input.password, user.passwordHash);
      if (!valid) {
        throw new HttpError(401, "INVALID_CREDENTIALS", "Invalid email or password");
      }

      await AuditLogModel.create({
        actorUserId: user._id,
        action: "USER_LOGIN",
        resourceType: "User",
        resourceId: user._id.toString(),
        requestId: authReq.id,
        metadata: { email: user.email },
      });

      const token = signJwt(
        { sub: user._id.toString(), email: user.email, role: user.role },
        config.JWT_SECRET,
      );

      return res.json({
        token,
        user: {
          id: user._id.toString(),
          email: user.email,
          name: user.name,
          role: user.role,
        },
      });
    }),
  );

  router.get(
    "/auth/me",
    requireAuth,
    asyncHandler(async (req, res) => {
      const authReq = req as AuthenticatedRequest;
      const user = await UserModel.findById(authReq.auth!.userId);
      if (!user) {
        throw new HttpError(404, "USER_NOT_FOUND", "User not found");
      }
      return res.json({
        user: {
          id: user._id.toString(),
          email: user.email,
          name: user.name,
          role: user.role,
        },
        authType: authReq.auth!.authType,
      });
    }),
  );

  router.post(
    "/api-keys",
    requireRole(["ADMIN", "DEVELOPER"]),
    asyncHandler(async (req, res) => {
      const input = createApiKeySchema.parse(req.body);
      const authReq = req as AuthenticatedRequest;

      const generated = generateApiKey(config.API_KEY_PEPPER);
      const created = await ApiKeyModel.create({
        userId: authReq.auth!.userId,
        name: input.name,
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        scopes: input.scopes,
      });

      await AuditLogModel.create({
        actorUserId: authReq.auth!.userId,
        action: "API_KEY_CREATED",
        resourceType: "ApiKey",
        resourceId: created._id.toString(),
        requestId: authReq.id,
        metadata: { name: created.name, keyPrefix: created.keyPrefix },
      });

      return res.status(201).json({
        apiKey: {
          id: created._id.toString(),
          name: created.name,
          keyPrefix: created.keyPrefix,
          scopes: created.scopes,
          createdAt: created.createdAt.toISOString(),
        },
        plaintextKey: generated.rawKey,
      });
    }),
  );

  router.get(
    "/api-keys",
    requireAuth,
    asyncHandler(async (req, res) => {
      const authReq = req as AuthenticatedRequest;
      const keys = await ApiKeyModel.find({ userId: authReq.auth!.userId }).sort({ createdAt: -1 });
      return res.json({
        items: keys.map((k) => ({
          id: k._id.toString(),
          name: k.name,
          keyPrefix: k.keyPrefix,
          scopes: k.scopes,
          lastUsedAt: k.lastUsedAt ? k.lastUsedAt.toISOString() : null,
          revokedAt: k.revokedAt ? k.revokedAt.toISOString() : null,
          createdAt: k.createdAt.toISOString(),
        })),
      });
    }),
  );

  router.delete(
    "/api-keys/:id",
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = req.params["id"] ?? "";
      const authReq = req as AuthenticatedRequest;
      if (!isValidObjectId(id)) {
        throw new HttpError(400, "INVALID_API_KEY_ID", "Invalid API key ID");
      }

      const key = await ApiKeyModel.findOneAndUpdate(
        { _id: id, userId: authReq.auth!.userId, revokedAt: null },
        { $set: { revokedAt: new Date() } },
        { new: true },
      );
      if (!key) {
        throw new HttpError(404, "API_KEY_NOT_FOUND", "Active API key not found");
      }

      await AuditLogModel.create({
        actorUserId: authReq.auth!.userId,
        action: "API_KEY_REVOKED",
        resourceType: "ApiKey",
        resourceId: key._id.toString(),
        requestId: authReq.id,
        metadata: { keyPrefix: key.keyPrefix },
      });

      return res.status(204).send();
    }),
  );

  router.get(
    "/audit-logs",
    requireRole(["ADMIN"]),
    asyncHandler(async (_req, res) => {
      const logs = await AuditLogModel.find().sort({ createdAt: -1 }).limit(100);
      return res.json({
        items: logs.map((l) => ({
          id: l._id.toString(),
          actorUserId: l.actorUserId ? l.actorUserId.toString() : null,
          action: l.action,
          resourceType: l.resourceType,
          resourceId: l.resourceId,
          requestId: l.requestId,
          metadata: l.metadata,
          createdAt: l.createdAt.toISOString(),
        })),
      });
    }),
  );

  return router;
}
