export function isUploadPathForNotebook(
  pathname: string,
  notebookId: string,
): boolean {
  if (!notebookId) {
    return false;
  }
  const escaped = notebookId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`^notebooks/${escaped}/([^/]+)$`).exec(pathname);
  if (!match) {
    return false;
  }
  const name = match[1];
  return name !== "." && name !== "..";
}
