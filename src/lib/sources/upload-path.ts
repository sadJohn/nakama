/**
 * 上传路径归属校验工具
 *
 * 知识源文件上传后，对象存储中的 key 形如 `notebooks/<notebookId>/<文件名>`。
 * 客户端会把这个 storageKey 回传给服务端创建知识源记录；此时必须校验该路径
 * 确实属于当前操作的笔记本，否则用户可能把 A 笔记本的文件冒充成 B 笔记本的内容。
 *
 * 本模块提供 `isUploadPathForNotebook` 做这项校验，规则：
 *  1. 路径必须严格匹配 `notebooks/<当前 notebookId>/<单段文件名>`（整串锚定）；
 *  2. notebookId 拼进正则前需转义，防止正则元字符导致误匹配 / 绕过；
 *  3. 文件名不得为 `.` 或 `..`，拦截路径穿越。
 */

/**
 * 判断上传路径是否合法归属于指定笔记本。
 *
 * @param pathname   待校验的存储路径，例如 `notebooks/abc-123/report.pdf`
 * @param notebookId 当前操作的笔记本 ID
 * @returns 属于该笔记本且格式安全时返回 true，否则 false
 */
export function isUploadPathForNotebook(
  pathname: string,
  notebookId: string,
): boolean {
  // 没有 notebookId 直接判非法，避免拼出 "notebooks//xxx" 这类错误正则
  if (!notebookId) {
    return false;
  }

  // notebookId 会被拼进正则表达式，必须先转义正则元字符（. * + ? ( ) [ ] { } 等），
  // 否则例如 ID 含 "." 时会被当作“任意字符”，导致路径校验被绕过
  const escaped = notebookId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  // 整串锚定匹配：^...$ 保证前后无多余字符，防止 xxx/notebooks/... 之类绕过；
  // ([^/]+) 捕获文件名段，要求为非斜杠字符，即只能是单段文件名而非更深子路径
  const match = new RegExp(`^notebooks/${escaped}/([^/]+)$`).exec(pathname);
  if (!match) {
    return false;
  }

  // 拒绝 "." / ".."：两者均为路径穿越载荷（如 notebooks/abc/.. 可能逃逸上级目录）
  const name = match[1];
  return name !== "." && name !== "..";
}
