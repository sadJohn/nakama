import "server-only";
import { isProbablyReaderable, Readability } from "@mozilla/readability";
import { JSDOM } from "jsdom";
import { extractText } from "unpdf";

export function extractTextFromMarkdown(markdown: string): string {
  return markdown
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .trim();
}

export async function extractPdfText(data: Uint8Array): Promise<string> {
  try {
    const { text } = await extractText(data, { mergePages: true });
    return Array.isArray(text) ? text.join("\n\n").trim() : text.trim();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`PDF 解析失败：${message}`);
  }
}

function htmlToMarkdown(html: string, dom: JSDOM): string {
  const container = dom.window.document.createElement("div");
  container.innerHTML = html;

  const blocks = containingBlocks(container);
  const parts: string[] = [];

  for (const element of blocks) {
    const tag = element.tagName.toLowerCase();
    const text = (element.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!text) {
      continue;
    }

    if (/^h[1-6]$/.test(tag)) {
      parts.push(`${"#".repeat(Number(tag[1]))} ${text}`);
    } else if (tag === "li") {
      parts.push(`- ${text}`);
    } else if (tag === "blockquote") {
      parts.push(`> ${text}`);
    } else if (tag === "pre") {
      parts.push(`\`\`\`\n${element.textContent ?? ""}\n\`\`\``);
    } else {
      parts.push(text);
    }
  }

  if (parts.length === 0) {
    return (dom.window.document.body.textContent ?? "")
      .replace(/\s+/g, " ")
      .trim();
  }

  return parts.join("\n\n");
}

const BLOCK_SELECTOR = "h1,h2,h3,h4,h5,h6,p,li,blockquote,pre";

function containingBlocks(root: Element): Element[] {
  const candidates = Array.from(root.querySelectorAll(BLOCK_SELECTOR));
  const topLevel = candidates.filter(
    (element) => !element.parentElement?.closest(BLOCK_SELECTOR),
  );

  if (topLevel.length > 0) {
    return topLevel;
  }
  return Array.from(root.querySelectorAll("div")).filter((element) =>
    element.textContent?.trim(),
  );
}

export function extractFromUrl(
  html: string,
  url: string,
): { title: string; markdown: string } {
  const dom = new JSDOM(html, { url });

  try {
    const document = dom.window.document;
    const fallbackTitle = document.title.trim();
    const article = isProbablyReaderable(document)
      ? new Readability(document).parse()
      : null;

    const content = article?.content ?? document.body?.innerHTML ?? "";
    const title =
      article?.title?.trim() || fallbackTitle || new URL(url).hostname;
    const markdown = htmlToMarkdown(content, dom);

    return { title, markdown };
  } finally {
    dom.window.close();
  }
}
