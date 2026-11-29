export function isUploadPathForNotebook(
  pathname: string,
  notebookId: string,
): boolean {
  if (!notebookId) {
    return false;
  }
  const escaped = notebookId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^notebooks/${escaped}/[^/]+$`).test(pathname);
}
