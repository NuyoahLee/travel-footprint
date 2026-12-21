import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express'

export class HttpError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'HttpError'
    this.status = status
  }
}

type AsyncRoute = (req: Request, res: Response, next: NextFunction) => Promise<unknown>

/** Express 4 不会自动捕获 async handler 的 rejection，这里统一转成 next(error)。 */
export function asyncHandler(handler: AsyncRoute): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next)
  }
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error)
    return
  }

  let status = 500
  let message = '服务器开了个小差，请稍后重试。'
  const errorName = error instanceof Error ? error.name : ''
  const errorCode = (error as { code?: string } | null)?.code
  const errorType = (error as { type?: string } | null)?.type

  if (error instanceof HttpError) {
    status = error.status
    message = error.message
  } else if (errorName === 'MulterError') {
    if (errorCode === 'LIMIT_FILE_SIZE') {
      status = 413
      message = '单张照片不能超过 8MB。'
    } else if (
      errorCode === 'LIMIT_FILE_COUNT' ||
      errorCode === 'LIMIT_UNEXPECTED_FILE'
    ) {
      status = 400
      message = '每段足迹最多上传 9 张照片。'
    } else {
      status = 400
      message = '照片上传失败，请检查文件后重试。'
    }
  } else if (errorType === 'entity.too.large') {
    status = 413
    message = '提交的内容太大了。'
  } else if (errorType === 'entity.parse.failed') {
    status = 400
    message = '提交的数据格式不正确。'
  }

  if (status >= 500) {
    console.error('[server error]', error)
  }

  res.status(status).json({ error: message })
}
