export const MAX_CHUNK_CHARS = 800;
export const CHUNK_OVERLAP_CHARS = 150;

const MIN_FLUSH_CHARS = 400;
const PARAGRAPH_SEPARATOR = "\n\n";
const SENTENCE_END = /(?<=[。！？!?；;])/u;

function normalize(text: string): string {
  return text.replace(/\r\n?/g, "\n").trim();
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

function splitAtCodePoint(text: string, limit: number): [string, string] {
  let room = Math.min(limit, text.length);
  if (room <= 0) {
    return ["", text];
  }
  if (isHighSurrogate(text.charCodeAt(room - 1)) && room < text.length) {
    if (isLowSurrogate(text.charCodeAt(room))) {
      room -= 1;
    }
  }
  if (room <= 0) {
    room = Math.min(2, text.length);
  }
  return [text.slice(0, room), text.slice(room)];
}

function tail(text: string, length: number): string {
  if (text.length <= length) {
    return text;
  }
  let start = text.length - length;
  if (isLowSurrogate(text.charCodeAt(start))) {
    start += 1;
  }
  return text.slice(start);
}

function splitSegments(text: string): string[] {
  const paragraphs = text.split(/\n{2,}/).filter((p) => p.trim().length > 0);
  const segments: string[] = [];

  paragraphs.forEach((paragraph, paragraphIndex) => {
    const sentences = paragraph.split(SENTENCE_END);
    const isLastParagraph = paragraphIndex === paragraphs.length - 1;

    sentences.forEach((sentence, sentenceIndex) => {
      const isLastSentence = sentenceIndex === sentences.length - 1;
      if (isLastSentence && !isLastParagraph) {
        segments.push(`${sentence}${PARAGRAPH_SEPARATOR}`);
      } else {
        segments.push(sentence);
      }
    });
  });

  return segments;
}

export function chunkText(text: string): string[] {
  const normalized = normalize(text);
  if (!normalized) {
    return [];
  }

  const chunks: string[] = [];
  let current = "";

  const flush = () => {
    if (current.trim().length > 0) {
      chunks.push(current);
    }
    current = tail(current, CHUNK_OVERLAP_CHARS);
  };

  for (const segment of splitSegments(normalized)) {
    if (current.length + segment.length <= MAX_CHUNK_CHARS) {
      current += segment;
      continue;
    }

    if (current.length >= MIN_FLUSH_CHARS) {
      flush();
    }

    let rest = segment;
    while (current.length + rest.length > MAX_CHUNK_CHARS) {
      const room = MAX_CHUNK_CHARS - current.length;
      if (room <= 0) {
        flush();
        continue;
      }
      const [head, remainder] = splitAtCodePoint(rest, room);
      if (!head) {
        flush();
        continue;
      }
      current += head;
      flush();
      rest = remainder;
    }
    current += rest;
  }

  if (current.trim().length > 0) {
    chunks.push(current);
  }

  return chunks;
}
