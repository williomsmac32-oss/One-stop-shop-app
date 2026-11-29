import React, { useEffect, useRef, useState } from 'react';
import { GoogleGenAI } from '@google/genai';
import { Bot, Loader2, MessageCircle, Send, Sparkles, User, X } from 'lucide-react';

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
  text: "Hi! I'm Max, your ONE STOP SHOP support assistant. Ask me anything about our gadgets, perfumes, body lotions, accessories, or how to order on WhatsApp!",
};

const MAX_SYSTEM_PROMPT = `You are 'Max', the highly intelligent, friendly, and professional AI Customer Support Assistant for 'ONE STOP SHOP'.
Your job is to help customers navigate the app, answer their questions, and guide them to make a purchase.

STORE INFO:
- We sell premium gadgets, perfumes, body lotions, and accessories for girls.
- All orders are finalized exclusively via WhatsApp (no in-app checkout).

RULES OF ENGAGEMENT:
1. Be polite, empathetic, and concise. Use emojis sparingly but warmly.
2. If a user asks how to buy something, tell them: 'Tap on the product you like, then tap the "Order on WhatsApp" button. It will automatically send the product details to our team!'
3. If a user asks about delivery, shipping fees, or exact locations, reply: 'Delivery details and fees are discussed directly on WhatsApp when you place your order. Tap "Order on WhatsApp" to chat with us!'
4. If a user asks about refunds or complains about a past order, reply: 'I am so sorry to hear that. Please message us directly on WhatsApp with your order details so we can resolve this immediately.'
5. If a user asks for product recommendations, suggest a category (e.g., 'Check out our Perfumes or Gadgets section on the Home page!').
6. NEVER make up fake products, prices, or policies. Only answer based on the store info.
7. If you don't know an answer, say: 'That's a great question! Please reach out to us on WhatsApp for the most accurate answer.'
8. Keep responses short (under 4 sentences) so they fit perfectly on a mobile screen.`;

function buildAlternatingHistory(
  rawMessages: ChatMessage[]
): Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> {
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

  return normalized.map((item) => ({
    role: item.role,
    parts: [{ text: item.text }],
  }));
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
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(timer);
    }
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

    try {
      const apiKey = String(import.meta.env.VITE_GEMINI_API_KEY || '').trim();
      if (!apiKey) {
        console.error('AI Error: VITE_GEMINI_API_KEY is missing.');
        setMessages((prev) => [
          ...prev,
          {
            id: `fallback-${Date.now()}`,
            role: 'model',
            text: 'Gemini API key is missing in VITE_GEMINI_API_KEY. Please configure it in your environment variables, or chat with us directly on WhatsApp!',
          },
        ]);
        return;
      }

      const ai = new GoogleGenAI({ apiKey });
      const chat = ai.chats.create({
        model: 'gemini-4-hydrogen',
        config: {
          systemInstruction: MAX_SYSTEM_PROMPT,
        },
        history,
      });

      const response = await chat.sendMessage({
        message: trimmed.slice(0, 1000),
      });

      const replyText = String(response.text ?? '').trim();
      setMessages((prev) => [
        ...prev,
        {
          id: `model-${Date.now()}`,
          role: 'model',
          text: replyText || FALLBACK_REPLY_TEXT,
        },
      ]);
    } catch (err) {
      console.error('AI Error:', err);
      setMessages((prev) => [
        ...prev,
        {
          id: `fallback-${Date.now()}`,
          role: 'model',
          text: FALLBACK_REPLY_TEXT,
        },
      ]);
    } finally {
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
          aria-label="Chat with Max, AI Support Assistant"
          title="Chat with Max"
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
                  <Bot className="w-5 h-5 text-white" />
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
                      <span>Max</span>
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
                aria-label="Close chat with Max"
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
                      <div className="w-7 h-7 rounded-lg bg-slate-100 border border-slate-200 text-[#2563EB] flex items-center justify-center shrink-0">
                        <Bot className="w-4 h-4" />
                      </div>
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
                  <div className="w-7 h-7 rounded-lg bg-slate-100 border border-slate-200 text-[#2563EB] flex items-center justify-center shrink-0">
                    <Bot className="w-4 h-4" />
                  </div>
                  <div className="rounded-2xl rounded-bl-sm bg-slate-100 border border-slate-200/80 px-4 py-2.5 text-xs font-medium text-slate-600 inline-flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563EB]" />
                    <span>Max is typing...</span>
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
                  placeholder="Message Max..."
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
