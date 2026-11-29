import { describe, expect, it } from "vitest";
import { isUploadPathForNotebook } from "@/lib/sources/upload-path";

const notebookId = "11111111-1111-4111-8111-111111111111";

describe("isUploadPathForNotebook", () => {
  it("只接受该笔记本下的一级文件名", () => {
    expect(
      isUploadPathForNotebook(`notebooks/${notebookId}/a.pdf`, notebookId),
    ).toBe(true);
    expect(
      isUploadPathForNotebook(`notebooks/${notebookId}/../x.pdf`, notebookId),
    ).toBe(false);
    expect(
      isUploadPathForNotebook(`notebooks/${notebookId}/..`, notebookId),
    ).toBe(false);
    expect(
      isUploadPathForNotebook(`notebooks/${notebookId}/sub/a.pdf`, notebookId),
    ).toBe(false);
    expect(isUploadPathForNotebook("notebooks/other/a.pdf", notebookId)).toBe(
      false,
    );
    expect(
      isUploadPathForNotebook(`notebooks/${notebookId}/`, notebookId),
    ).toBe(false);
  });
});
