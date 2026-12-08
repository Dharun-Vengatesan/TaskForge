import type { NextFunction, Request, Response } from "express";
import type { ApiConfig } from "@taskforge/config";
import { ApiKeyModel, UserModel } from "@taskforge/db";
import type { UserRole } from "@taskforge/shared";
import { hashApiKey, verifyJwt } from "../security/crypto.js";
import { HttpError } from "../utils/serializers.js";

export interface AuthContext {
  userId: string;
  email: string;
  role: UserRole;
  authType: "jwt" | "api_key";
  apiKeyId?: string;
}

export type AuthenticatedRequest = Request & {
  id: string;
  traceId: string;
  auth?: AuthContext;
};

/**
 * Resolves JWT Bearer token or `x-api-key` header into `req.auth` when present.
 */
export function attachAuthMiddleware(config: ApiConfig) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const authHeader = req.headers.authorization;
      const apiKeyHeader = req.headers["x-api-key"];

      if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
        const token = authHeader.slice(7).trim();
        const claims = verifyJwt(token, config.JWT_SECRET);
        if (!claims) {
          return next(new HttpError(401, "INVALID_TOKEN", "Invalid or expired bearer token"));
        }
        authReq.auth = {
          userId: claims.sub,
          email: claims.email,
          role: claims.role,
          authType: "jwt",
        };
        return next();
      }

      if (typeof apiKeyHeader === "string" && apiKeyHeader.trim().length > 0) {
        const keyHash = hashApiKey(apiKeyHeader.trim(), config.API_KEY_PEPPER);
        const keyDoc = await ApiKeyModel.findOne({ keyHash, revokedAt: null });
        if (!keyDoc || (keyDoc.expiresAt && keyDoc.expiresAt < new Date())) {
          return next(new HttpError(401, "INVALID_API_KEY", "Invalid or revoked API key"));
        }
        const user = await UserModel.findById(keyDoc.userId);
        if (!user || !user.isActive) {
          return next(new HttpError(401, "INVALID_API_KEY", "API key owner is inactive"));
        }
        await ApiKeyModel.updateOne({ _id: keyDoc._id }, { $set: { lastUsedAt: new Date() } });
        authReq.auth = {
          userId: user._id.toString(),
          email: user.email,
          role: user.role,
          authType: "api_key",
          apiKeyId: keyDoc._id.toString(),
        };
        return next();
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const authReq = req as AuthenticatedRequest;
  if (!authReq.auth) {
    return next(new HttpError(401, "UNAUTHORIZED", "Authentication required"));
  }
  next();
}

export function requireRole(allowedRoles: readonly UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const authReq = req as AuthenticatedRequest;
    if (!authReq.auth) {
      return next(new HttpError(401, "UNAUTHORIZED", "Authentication required"));
    }
    if (!allowedRoles.includes(authReq.auth.role)) {
      return next(
        new HttpError(
          403,
          "FORBIDDEN",
          `Role ${authReq.auth.role} is not permitted for this action`,
        ),
      );
    }
    next();
  };
}

/**
 * Enforces authentication and role checks when `AUTH_REQUIRED=true` in config.
 */
export function enforceIfAuthRequired(config: ApiConfig, allowedRoles: readonly UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!config.AUTH_REQUIRED) {
      return next();
    }
    requireRole(allowedRoles)(req, res, next);
  };
}
