import "server-only";

/**
 * 文本提取工具模块
 *
 * 本模块提供多种来源（Markdown 文本、PDF 二进制、网页 HTML）的纯文本 / Markdown 提取能力，
 * 供 AI 相关流程在消费外部内容前先做“清洗与归一化”。
 *
 * 核心能力：
 *  1. extractTextFromMarkdown —— 对已有的 Markdown 文本做标准化（BOM 移除、换行归一、首尾空白裁剪）。
 *  2. extractPdfText          —— 使用 unpdf 解析 PDF 二进制，合并所有页面为一段连续文本。
 *  3. extractFromUrl          —— 抓取到的网页 HTML 先经 Readability 抽取正文，再转换为 Markdown。
 *
 * 依赖说明：
 *  - "@mozilla/readability"：Firefox 阅读器同款正文抽取算法，识别并剥离导航、广告等噪声。
 *  - "jsdom"：在 Node 服务端模拟 DOM，供 Readability 与自定义 HTML→Markdown 转换使用。
 *  - "unpdf"：纯 JS 实现的 PDF 文本抽取，无需原生依赖，适合 Serverless / 边缘运行时。
 */
import { isProbablyReaderable, Readability } from "@mozilla/readability";
import { JSDOM } from "jsdom";
import { extractText } from "unpdf";

/**
 * 对输入的 Markdown 文本做轻量标准化，避免上游内容携带不可见字符影响后续处理。
 *
 * 处理步骤：
 *  1. 去除开头的 BOM（U+FEFF）：部分编辑器 / 编码转换会在文件头部塞入 BOM。
 *  2. 将 CRLF（\r\n）与单独的 CR（\r）统一替换为 LF（\n）：跨平台换行归一。
 *  3. trim 掉首尾空白字符：去除粘贴时常见的前后空行。
 *
 * @param markdown 原始 Markdown 字符串
 * @returns 标准化后的 Markdown 字符串
 */
export function extractTextFromMarkdown(markdown: string): string {
  return markdown
    .replace(/^\uFEFF/, "") // 移除开头 BOM
    .replace(/\r\n?/g, "\n") // CRLF / CR → LF
    .trim();
}

/**
 * 从 PDF 二进制数据中提取纯文本。
 *
 * 使用 unpdf 的 extractText，并开启 mergePages：把多页文本合并为一个字符串，
 * 页面之间用空行分隔，便于后续按段落切分或喂给 LLM。
 *
 * @param data PDF 文件的二进制内容（Uint8Array）
 * @returns 合并后的全文文本，已 trim
 * @throws 当 PDF 损坏 / 加密 / 不可解析时，抛出带中文描述的 Error
 */
export async function extractPdfText(data: Uint8Array): Promise<string> {
  try {
    // mergePages: true → 返回单个字符串；否则返回每页一个字符串的数组
    const { text } = await extractText(data, { mergePages: true });
    // 兼容两种返回形态：数组（未合并）或字符串（已合并）
    return Array.isArray(text) ? text.join("\n\n").trim() : text.trim();
  } catch (error) {
    // 统一错误信息格式，便于上层定位解析失败原因
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`PDF 解析失败：${message}`);
  }
}

/**
 * 将一段 HTML 片段转换为轻量 Markdown。
 *
 * 设计思路：不引入完整的 html-to-markdown 库（体积大、规则复杂），而是只提取
 * “块级语义元素”（标题、段落、列表项、引用、代码块），其余标签退化为纯文本。
 * 这样足以满足“喂给 LLM 阅读”的需求，同时保持依赖最小。
 *
 * @param html 待转换的 HTML 字符串（通常是 Readability 抽取出的正文）
 * @param dom  已构造好的 JSDOM 实例，用于创建临时容器元素
 * @returns 转换后的 Markdown 字符串；若未提取到任何块，则回退为 body 的纯文本
 */
function htmlToMarkdown(html: string, dom: JSDOM): string {
  // 用一个离屏 div 挂载 HTML，避免污染原始 document
  const container = dom.window.document.createElement("div");
  container.innerHTML = html;

  // 收集所有“顶层块级元素”，过滤掉嵌套在其它块内的重复节点（如 <p> 内的 <li> 不会出现，但防御性处理）
  const blocks = containingBlocks(container);
  const parts: string[] = [];

  for (const element of blocks) {
    const tag = element.tagName.toLowerCase();
    // 折叠所有空白（包括换行、多空格）为单个空格，再裁剪首尾，避免 Markdown 出现多余空白
    const text = (element.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!text) {
      continue;
    }

    // 按标签类型转换为对应的 Markdown 语法
    if (/^h[1-6]$/.test(tag)) {
      // 标题：h1 → #、h2 → ## …… tag[1] 取到数字字符
      parts.push(`${"#".repeat(Number(tag[1]))} ${text}`);
    } else if (tag === "li") {
      // 列表项统一用无序列表标记（有序/无序差异对 LLM 语义影响很小）
      parts.push(`- ${text}`);
    } else if (tag === "blockquote") {
      parts.push(`> ${text}`);
    } else if (tag === "pre") {
      // 代码块：保留原始内容（不做空白折叠），用围栏包裹
      parts.push(`\`\`\`\n${element.textContent ?? ""}\n\`\`\``);
    } else {
      // p / div 等：直接作为段落文本
      parts.push(text);
    }
  }

  // 兜底：如果页面没有任何语义化块级元素（例如纯 <div> 布局且 containingBlocks 回退也未命中），
  // 直接取 body 的全部文本并折叠空白，保证至少有内容返回
  if (parts.length === 0) {
    return (dom.window.document.body.textContent ?? "")
      .replace(/\s+/g, " ")
      .trim();
  }

  // 块之间用空行分隔，符合 Markdown 段落语义
  return parts.join("\n\n");
}

/**
 * 需要识别的“块级语义元素”选择器。
 * 只关心对阅读有意义的结构标签，不处理 table / figure 等复杂结构（退化为纯文本）。
 */
const BLOCK_SELECTOR = "h1,h2,h3,h4,h5,h6,p,li,blockquote,pre";

/**
 * 从根节点中提取“顶层”块级元素。
 *
 * “顶层”的定义：该元素的祖先链上不存在另一个块级语义元素。
 * 这样做是为了避免重复输出——例如 <blockquote><p>...</p></blockquote> 中，
 * 只输出 <blockquote> 的文本，不会再把内部 <p> 单独输出一次。
 *
 * 若整段 HTML 完全没有语义化块级元素，则回退为收集所有带文本的 <div>，
 * 尽可能保留内容不丢失。
 *
 * @param root 根元素（通常是挂载了 HTML 的离屏 div）
 * @returns 去重后的顶层块级元素列表
 */
function containingBlocks(root: Element): Element[] {
  const candidates = Array.from(root.querySelectorAll(BLOCK_SELECTOR));
  // 过滤掉“父级链上还有块级元素”的节点，只保留最外层
  const topLevel = candidates.filter(
    (element) => !element.parentElement?.closest(BLOCK_SELECTOR),
  );

  if (topLevel.length > 0) {
    return topLevel;
  }
  // 回退策略：无语义标签时，取所有非空 div
  return Array.from(root.querySelectorAll("div")).filter((element) =>
    element.textContent?.trim(),
  );
}

/**
 * 从网页 HTML 中提取标题与正文 Markdown。
 *
 * 流程：
 *  1. 用 JSDOM 解析 HTML，并传入原始 url（让相对链接 / 资源路径能正确解析）。
 *  2. 先用 isProbablyReaderable 预判该页面是否适合用 Readability 抽取正文
 *     （避免对导航页、登录页等强行抽取导致内容错乱）。
 *  3. 适合则用 Readability 解析得到 article（含 title 与 content）；否则直接用整个 body。
 *  4. 将正文 HTML 经 htmlToMarkdown 转为 Markdown。
 *  5. 在 finally 中关闭 window，释放 JSDOM 资源，避免内存泄漏。
 *
 * @param html 网页的完整 HTML 源码
 * @param url  网页的原始 URL，用于 JSDOM 解析相对路径与生成兜底标题
 * @returns 包含 title（标题）与 markdown（正文 Markdown）的对象
 */
export function extractFromUrl(
  html: string,
  url: string,
): { title: string; markdown: string } {
  const dom = new JSDOM(html, { url });

  try {
    const document = dom.window.document;
    // 优先取 <title> 作为兜底标题
    const fallbackTitle = document.title.trim();
    // 预判是否可抽取正文；可抽取则交给 Readability，否则 article 为 null
    const article = isProbablyReaderable(document)
      ? new Readability(document).parse()
      : null;

    // 正文 HTML：Readability 抽中的 content > body .innerHTML > 空串
    const content = article?.content ?? document.body?.innerHTML ?? "";
    // 标题优先级：Readability 解析出的标题 > <title> > 域名
    const title =
      article?.title?.trim() || fallbackTitle || new URL(url).hostname;
    const markdown = htmlToMarkdown(content, dom);

    return { title, markdown };
  } finally {
    // 无论成功或异常，都要释放 JSDOM 占用的资源（window / 定时器等）
    dom.window.close();
  }
}
