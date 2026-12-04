/**
 * 知识源相关的共享类型。
 *
 * 这些类型同时被客户端组件和 Server Action 使用，放在独立的 shared 模块里，
 * 避免 Server Action 反过来 import 带 "use client" 的组件文件。
 */

/** 知识源处理状态 */
export type SourceStatus = "PENDING" | "PROCESSING" | "READY" | "FAILED";

/** 知识源来源类型 */
export type SourceType = "PDF" | "MD" | "URL" | "TEXT";

/** 客户端列表项所需的最小字段集 */
export interface SourceListItem {
  id: string;
  title: string;
  type: SourceType;
  status: SourceStatus;
  errorMessage: string | null;
}
