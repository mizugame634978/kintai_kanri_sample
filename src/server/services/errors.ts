export type AppErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'INVALID_CREDENTIALS'
  | 'ACCOUNT_INACTIVE'
  | 'ALREADY_CLOCKED_IN'
  | 'ALREADY_CLOCKED_OUT'
  | 'NOT_CLOCKED_IN'
  | 'ALREADY_ON_BREAK'
  | 'NOT_ON_BREAK'
  | 'BREAK_NOT_ENDED'
  | 'ALREADY_DECIDED'
  | 'SELF_APPROVAL_FORBIDDEN'
  | 'INSUFFICIENT_LEAVE_BALANCE';

const STATUS_BY_CODE: Record<AppErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  INVALID_CREDENTIALS: 401,
  ACCOUNT_INACTIVE: 403,
  ALREADY_CLOCKED_IN: 409,
  ALREADY_CLOCKED_OUT: 409,
  NOT_CLOCKED_IN: 409,
  ALREADY_ON_BREAK: 409,
  NOT_ON_BREAK: 409,
  BREAK_NOT_ENDED: 409,
  ALREADY_DECIDED: 409,
  SELF_APPROVAL_FORBIDDEN: 403,
  INSUFFICIENT_LEAVE_BALANCE: 409,
};

/** ドメイン／アプリケーション層の想定内エラー */
export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly status: number;

  constructor(code: AppErrorCode, message: string) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = STATUS_BY_CODE[code];
  }
}

export function assert(
  condition: unknown,
  code: AppErrorCode,
  message: string,
): asserts condition {
  if (!condition) {
    throw new AppError(code, message);
  }
}
