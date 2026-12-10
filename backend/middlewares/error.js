export default class ErrorHandler extends Error {
  constructor(message, status = 500, code, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

const statusCodes = {
  400: "BAD_REQUEST",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "CONFLICT",
  413: "UPLOAD_LIMIT",
  422: "INVALID_INPUT",
  429: "RATE_LIMITED",
  503: "UNAVAILABLE",
};

export function notFound(req, res, next) {
  next(new ErrorHandler("This API route does not exist.", 404));
}

export function mapError(error) {
  let failure = error;
  if (error.name === "MulterError") {
    const tooLarge = error.code === "LIMIT_FILE_SIZE";
    failure = new ErrorHandler(tooLarge ? "The image exceeds the upload limit." : "Invalid multipart upload.", tooLarge ? 413 : 422);
  } else if (error.name === "CastError" || error.name === "ValidationError") {
    failure = new ErrorHandler("One or more fields are invalid.", 422);
  } else if (error.type === "entity.parse.failed") {
    failure = new ErrorHandler("Malformed request body.", 400);
  } else if (error.type === "entity.too.large") {
    failure = new ErrorHandler("The request exceeds the size limit.", 413);
  } else if (error.code === 11000) {
    failure = new ErrorHandler("The requested value is already in use.", 409);
  }
  return failure instanceof ErrorHandler ? failure : new ErrorHandler("An unexpected server error occurred.");
}

export function errorMiddleware(error, req, res, next) {
  if (res.headersSent) return next(error);
  const failure = mapError(error);
  const status = failure.status;
  if (status >= 500) {
    req.app.locals.logger.warn({ requestId: req.id, status, event: "request_failed" });
  } else if ([401, 403, 429].includes(status)) {
    req.app.locals.logger.info({ requestId: req.id, status, event: "request_denied" });
  }
  return res.status(status).json({
    success: false,
    code: failure.code || statusCodes[status] || "INTERNAL_ERROR",
    message: status === 500 ? "An unexpected server error occurred." : failure.message,
    ...(failure.fields && { fields: failure.fields }),
    ...(failure.auction && { auction: failure.auction }),
  });
}
