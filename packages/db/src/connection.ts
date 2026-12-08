import mongoose from "mongoose";

/**
 * Connect Mongoose to MongoDB with sensible pool and timeout defaults.
 */
export async function connectMongo(uri: string): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }
  return mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
    maxPoolSize: 10,
  });
}

/**
 * Gracefully close the active Mongoose connection.
 */
export async function disconnectMongo(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

/**
 * Ping MongoDB for readiness checks.
 */
export async function pingMongo(): Promise<boolean> {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    return false;
  }
  const result = await mongoose.connection.db.admin().ping();
  return result["ok"] === 1;
}

/**
 * Validate whether a string is a valid MongoDB ObjectId.
 */
export function isValidObjectId(id: string): boolean {
  return mongoose.Types.ObjectId.isValid(id);
}
