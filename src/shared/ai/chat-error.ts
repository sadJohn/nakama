export function describeChatError(error: Error): string {
  if (/429|请求过于频繁/.test(error.message)) {
    return "请求过于频繁，请稍后再试";
  }
  if (/401|403/.test(error.message)) {
    return "登录已失效，请刷新页面重新登录";
  }
  return error.message || "对话失败，请重试";
}
