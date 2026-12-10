import mongoose from "mongoose";

export function connection(settings) {
  return mongoose.connect(settings.mongoUri, {
    dbName: settings.mongoDbName,
    autoIndex: false,
    autoCreate: false,
    serverSelectionTimeoutMS: 8000,
    ...((settings.localMedia || settings.localMail) && { directConnection: true }),
  });
}
