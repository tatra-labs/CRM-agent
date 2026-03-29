import { apiFetch } from "@/lib/api/client";
import { apiRoutes } from "@/lib/api/routes";
import {
  chatHistoryResponseSchema,
  chatResponseSchema,
} from "@/lib/types/api";

import type { ChatHistoryResponse, ChatRequest, ChatResponse } from "@/lib/types/api";

export async function fetchChat(body: ChatRequest): Promise<ChatResponse> {
  const res = await apiFetch(apiRoutes.chat, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    schema: chatResponseSchema,
  });
  if (!res) throw new Error("Empty chat response");
  return res;
}

export async function fetchChatHistory(
  sessionId: string,
): Promise<ChatHistoryResponse> {
  const res = await apiFetch(apiRoutes.chatHistory(sessionId), {
    method: "GET",
    schema: chatHistoryResponseSchema,
  });
  if (!res) throw new Error("Empty chat history response");
  return res;
}
