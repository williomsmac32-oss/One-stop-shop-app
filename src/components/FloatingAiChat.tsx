import React, { useEffect, useRef, useState } from 'react';
import { Bot, Loader2, MessageCircle, Send, Sparkles, User, X } from 'lucide-react';
import { buildApiUrl } from '../lib/apiClient';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
}

interface FloatingAiChatProps {
  elevatedBottom?: boolean;
}

const MAX_HISTORY_MESSAGES = 10;

const FALLBACK_REPLY_TEXT =
  "I'm having a little trouble connecting right now. Please try again in a moment, or chat with us directly on WhatsApp!";

const INITIAL_ASSISTANT_MESSAGE: ChatMessage = {
  id: 'welcome',
  role: 'model',
  text: "Hey! I'm Mark 😎 Welcome to ONE STOP SHOP! Ask me anything about our gadgets, perfumes, body lotions, accessories, or how to order on WhatsApp.",
};

function buildAlternatingHistory(
  rawMessages: ChatMessage[]
): Array<{ role: 'user' | 'model'; text: string }> {
  const recent = rawMessages
    .filter((m) => m.id !== 'welcome' && m.text.trim().length > 0)
    .slice(-MAX_HISTORY_MESSAGES);

  const normalized: Array<{ role: 'user' | 'model'; text: string }> = [];
  for (const item of recent) {
    const cleanText = item.text.trim().slice(0, 1500);
    if (normalized.length === 0) {
      if (item.role === 'user') {
        normalized.push({ role: 'user', text: cleanText });
      }
      continue;
    }
    const prev = normalized[normalized.length - 1];
    if (prev.role === item.role) {
      normalized[normalized.length - 1] = {
        role: item.role,
        text: `${prev.text}\n${cleanText}`.slice(0, 1500),
      };
    } else {
      normalized.push({ role: item.role, text: cleanText });
    }
  }

  if (normalized.length > 0 && normalized[normalized.length - 1].role === 'user') {
    normalized.pop();
  }

  return normalized;
}

export const FloatingAiChat: React.FC<FloatingAiChatProps> = ({
  elevatedBottom = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    INITIAL_ASSISTANT_MESSAGE,
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(focusTimer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const scrollTimer = window.setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({
        behavior: sending ? 'auto' : 'smooth',
      });
    }, 80);
    return () => window.clearTimeout(scrollTimer);
  }, [isOpen, messages, sending]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    const history = buildAlternatingHistory(messages);

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const assistantId = `model-${Date.now()}`;
    let accumulated = '';
    let rafId: number | null = null;

    const flushAssistantText = (text: string) => {
      setMessages((prev) => {
        const exists = prev.some((m) => m.id === assistantId);
        if (exists) {
          return prev.map((m) => (m.id === assistantId ? { ...m, text } : m));
        }
        return [...prev, { id: assistantId, role: 'model', text }];
      });
    };

    const scheduleFlush = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (accumulated.length > 0) {
          flushAssistantText(accumulated);
        }
      });
    };

    const cancelScheduledFlush = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const requestJsonFallback = async (): Promise<string> => {
      const fallbackRes = await fetch(buildApiUrl('/api/ai/help-chat'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: trimmed, history }),
        signal: controller.signal,
      });
      const data = (await fallbackRes.json().catch(() => ({}))) as {
        reply?: string;
        error?: string;
        code?: string;
      };
      if (!fallbackRes.ok) {
        const err = new Error(data.error || `HTTP ${fallbackRes.status}`) as Error & {
          status?: number;
          code?: string;
        };
        err.status = fallbackRes.status;
        err.code = data.code;
        throw err;
      }
      return String(data.reply ?? '').trim();
    };

    try {
      let receivedStreamText = false;

      try {
        const streamRes = await fetch(buildApiUrl('/api/ai/help-chat/stream'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: trimmed, history }),
          signal: controller.signal,
        });

        const contentType = (streamRes.headers.get('content-type') || '').toLowerCase();

        if (streamRes.ok && contentType.includes('text/event-stream') && streamRes.body) {
          const reader = streamRes.body.getReader();
          const decoder = new TextDecoder();
          let sseBuffer = '';

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            sseBuffer += decoder.decode(value, { stream: true });

            const events = sseBuffer.split('\n\n');
            sseBuffer = events.pop() ?? '';

            for (const eventChunk of events) {
              for (const rawLine of eventChunk.split('\n')) {
                const line = rawLine.trim();
                if (!line.startsWith('data:')) continue;
                const payloadText = line.slice(5).trim();
                if (!payloadText) continue;

                let payload: { delta?: string; done?: boolean; error?: string; code?: string };
                try {
                  payload = JSON.parse(payloadText) as {
                    delta?: string;
                    done?: boolean;
                    error?: string;
                    code?: string;
                  };
                } catch {
                  continue;
                }

                if (payload.error) {
                  const err = new Error(payload.error) as Error & {
                    code?: string;
                    skipJsonFallback?: boolean;
                  };
                  err.code = payload.code;
                  err.skipJsonFallback = payload.code === 'GEMINI_RATE_LIMIT';
                  throw err;
                }
                if (typeof payload.delta === 'string' && payload.delta.length > 0) {
                  accumulated += payload.delta;
                  receivedStreamText = true;
                  scheduleFlush();
                }
              }
            }
          }

          cancelScheduledFlush();
          if (accumulated.trim().length > 0) {
            flushAssistantText(accumulated.trim());
          }
        } else if (!streamRes.ok) {
          const errPayload = (await streamRes.json().catch(() => ({}))) as {
            error?: string;
            code?: string;
          };
          const err = new Error(errPayload.error || `HTTP ${streamRes.status}`) as Error & {
            status?: number;
            code?: string;
            skipJsonFallback?: boolean;
          };
          err.status = streamRes.status;
          err.code = errPayload.code;
          err.skipJsonFallback =
            streamRes.status === 400 ||
            streamRes.status === 403 ||
            streamRes.status === 429;
          throw err;
        }
      } catch (streamErr) {
        cancelScheduledFlush();
        if (controller.signal.aborted) {
          return;
        }
        const typedErr = streamErr as Error & { skipJsonFallback?: boolean };
        if (typedErr?.skipJsonFallback) {
          throw streamErr;
        }
        if (receivedStreamText && accumulated.trim().length > 0) {
          flushAssistantText(accumulated.trim());
        } else {
          console.warn('Streaming fallback to JSON endpoint:', streamErr);
          const replyText = await requestJsonFallback();
          accumulated = replyText || FALLBACK_REPLY_TEXT;
          flushAssistantText(accumulated);
          receivedStreamText = true;
        }
      }

      if (accumulated.trim().length === 0) {
        const replyText = await requestJsonFallback();
        flushAssistantText(replyText || FALLBACK_REPLY_TEXT);
      }
    } catch (err) {
      cancelScheduledFlush();
      if (controller.signal.aborted) {
        return;
      }
      const typedErr = err as Error & { status?: number; code?: string };
      const isRateLimit =
        typedErr?.status === 429 || typedErr?.code === 'GEMINI_RATE_LIMIT';
      if (isRateLimit) {
        console.warn('AI chat rate limit reached:', typedErr.message);
      } else {
        console.error('AI Error:', err);
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `fallback-${Date.now()}`,
          role: 'model',
          text: isRateLimit
            ? "Whew, I'm getting tons of chats right now! 😅 Try again in a bit, or hit us up on WhatsApp and we'll sort you out immediately! 📲"
            : FALLBACK_REPLY_TEXT,
        },
      ]);
    } finally {
      cancelScheduledFlush();
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setSending(false);
    }
  };

  const fabPositionClass = elevatedBottom
    ? 'bottom-20 right-4 sm:bottom-20 sm:right-6'
    : 'bottom-20 right-4 md:bottom-6 md:right-6';

  return (
    <>
      {/* Floating Action Button (FAB) */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Chat with Mark, AI Support Assistant"
          title="Chat with Mark"
          className={`fixed ${fabPositionClass} z-40 w-14 h-14 rounded-full bg-[#2563EB] hover:bg-[#1E3A8A] text-white border-2 border-white shadow-xl flex items-center justify-center transition-transform active:scale-95 cursor-pointer`}
        >
          <MessageCircle className="w-6 h-6" />
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-emerald-400 border-2 border-white"
          />
        </button>
      )}

      {/* Chat Window (Bottom Sheet on Mobile, Floating Modal Card on Desktop) */}
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="floating-ai-chat-title"
          onClick={() => setIsOpen(false)}
          className="fixed inset-0 z-50 bg-[#0F172A]/45 backdrop-blur-[2px] flex items-end justify-center sm:justify-end p-0 sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:w-[400px] h-[82dvh] sm:h-[560px] rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white flex flex-col overflow-hidden shadow-2xl animate-in slide-in-from-bottom-4 duration-200"
          >
            {/* Header: Max + Green Online Dot */}
            <div className="shrink-0 px-5 py-4 bg-[#2563EB] text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <img
                    src="https://api.dicebear.com/7.x/adventurer/png?seed=Jack&backgroundColor=b6e3f4"
                    alt="Mark"
                    className="w-10 h-10 rounded-xl object-cover bg-white"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#2563EB]"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2
                      id="floating-ai-chat-title"
                      className="font-display font-bold text-base truncate flex items-center gap-1.5"
                    >
                      <span>Mark</span>
                      <Sparkles className="w-3.5 h-3.5 text-[#DBEAFE] shrink-0" />
                    </h2>
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-100 bg-white/15 px-2 py-0.5 rounded-full">
                      <span className="w-2 h-2 rounded-full bg-emerald-400" />
                      <span>Online</span>
                    </span>
                  </div>
                  <p className="text-[11px] text-[#DBEAFE] truncate">
                    ONE STOP SHOP &bull; AI Support Assistant
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close chat with Mark"
                className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Message Area */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5 bg-white">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex items-end gap-2.5 ${
                      isUser ? 'justify-end' : 'justify-start'
                    }`}
                  >
                    {!isUser && (
                      <img
                        src="https://api.dicebear.com/7.x/adventurer/png?seed=Jack&backgroundColor=b6e3f4"
                        alt="Mark"
                        className="w-7 h-7 rounded-lg object-cover shrink-0 bg-white border border-slate-200"
                      />
                    )}

                    <div
                      className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                        isUser
                          ? 'bg-[#2563EB] text-white rounded-br-sm'
                          : 'bg-slate-100 border border-slate-200/80 text-[#0F172A] rounded-bl-sm'
                      }`}
                    >
                      {msg.text}
                    </div>

                    {isUser && (
                      <div className="w-7 h-7 rounded-lg bg-[#1E3A8A] text-white flex items-center justify-center shrink-0">
                        <User className="w-4 h-4" />
                      </div>
                    )}
                  </div>
                );
              })}

              {sending && (
                <div className="flex items-end gap-2.5 justify-start">
                  <img
                    src="https://api.dicebear.com/7.x/adventurer/png?seed=Jack&backgroundColor=b6e3f4"
                    alt="Mark"
                    className="w-7 h-7 rounded-lg object-cover shrink-0 bg-white border border-slate-200"
                  />
                  <div className="rounded-2xl rounded-bl-sm bg-slate-100 border border-slate-200/80 px-4 py-2.5 text-xs font-medium text-slate-600 inline-flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563EB]" />
                    <span>Mark is typing...</span>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Quick Prompts + Input Bar */}
            <form
              onSubmit={handleSend}
              className="shrink-0 p-3.5 bg-white border-t border-slate-200 space-y-2.5"
            >
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {[
                  'How do I buy?',
                  'Delivery fees?',
                  'What do you recommend?',
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={sending}
                    onClick={() => setInput(q)}
                    className="px-2.5 py-1 rounded-lg border border-[#DBEAFE] bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[11px] font-medium text-[#1E3A8A] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <input
                  ref={inputRef}
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  disabled={sending}
                  placeholder="Message Mark..."
                  maxLength={1000}
                  className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE] disabled:bg-slate-50"
                />
                <button
                  type="submit"
                  disabled={sending || !input.trim()}
                  aria-label="Send message"
                  className="min-h-[44px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
                >
                  {sending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <span>Send</span>
                      <Send className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
