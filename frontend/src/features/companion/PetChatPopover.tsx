import { useEffect, useRef, useState } from 'react';
import { Bot, Send, Sparkles, Trash2, X } from 'lucide-react';

import { Badge, Button } from '@/design-system/primitives';
import * as api from '@/lib/tauri';
import type {
  PendingPetAskInfo,
  PetChatAction,
  PetChatMessageRecord,
} from '@/lib/types';

interface PetChatPopoverProps {
  locale: 'en' | 'vi';
  projectId?: string | null;
  pendingAsks: PendingPetAskInfo[];
  onAskResolved: (askId: string) => void;
  onActionExecuted?: (action: PetChatAction) => void;
  onClose: () => void;
}

export function PetChatPopover({
  locale,
  projectId,
  pendingAsks,
  onAskResolved,
  onActionExecuted,
  onClose,
}: PetChatPopoverProps) {
  const isVi = locale === 'vi';
  const [messages, setMessages] = useState<PetChatMessageRecord[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [askReplyDraft, setAskReplyDraft] = useState('');
  const [answering, setAnswering] = useState(false);
  const composingRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void api.petChatHistory(40).then(setMessages).catch(() => {});
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages.length]);

  const sendMessage = async (textOverride?: string) => {
    const clean = (textOverride ?? input).trim();
    if (!clean || sending) return;
    if (!textOverride) setInput('');
    setSending(true);
    const tempUser: PetChatMessageRecord = {
      id: `tmp-${Date.now()}`,
      role: 'user',
      source: 'user',
      content: clean,
      actionJson: null,
      createdAt: Date.now(),
    };
    setMessages((prev) => [...prev, tempUser]);
    try {
      const reply = await api.petChatSend(clean, projectId);
      setMessages((prev) => [
        ...prev,
        {
          id: `ast-${Date.now()}`,
          role: 'assistant',
          source: reply.source,
          content: reply.reply,
          actionJson: reply.action ? JSON.stringify(reply.action) : null,
          createdAt: Date.now(),
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          source: 'error',
          content: err instanceof Error ? err.message : String(err),
          actionJson: null,
          createdAt: Date.now(),
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleAnswerAsk = async (askId: string, value: string | null, dismissed = false) => {
    setAnswering(true);
    try {
      await api.answerPetAsk(askId, value, dismissed);
      setAskReplyDraft('');
      onAskResolved(askId);
    } finally {
      setAnswering(false);
    }
  };

  const handleRunAction = async (action: PetChatAction) => {
    try {
      await api.petChatExecuteAction(action, projectId);
      onActionExecuted?.(action);
      setMessages((prev) => [
        ...prev,
        {
          id: `ok-${Date.now()}`,
          role: 'assistant',
          source: 'local',
          content: isVi ? `Đã thực hiện: ${action.label}` : `Done: ${action.label}`,
          actionJson: null,
          createdAt: Date.now(),
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `aerr-${Date.now()}`,
          role: 'assistant',
          source: 'error',
          content: err instanceof Error ? err.message : String(err),
          actionJson: null,
          createdAt: Date.now(),
        },
      ]);
    }
  };

  const activeAsk = pendingAsks[0] ?? null;

  return (
    <div
      className="fc-glass-surface flex w-[340px] max-w-[92vw] flex-col overflow-hidden rounded-2xl shadow-2xl"
      style={{
        height: activeAsk ? '460px' : '400px',
        color: 'var(--fb-on-surface)',
        border: '1px solid var(--fb-card-border)',
      }}
      data-testid="pet-chat-popover"
    >
      {/* Header */}
      <div
        className="flex shrink-0 items-center justify-between gap-2 px-3 py-2"
        style={{ borderBottom: '1px solid var(--fb-card-border)' }}
      >
        <div className="flex items-center gap-1.5 text-xs font-semibold">
          <Sparkles size={13} style={{ color: 'var(--fb-primary)' }} />
          <span>{isVi ? 'Ferro Pet Chat' : 'Ferro Pet Chat'}</span>
          {pendingAsks.length > 0 ? (
            <Badge variant="accent" className="text-[9px]">
              {pendingAsks.length} MCP
            </Badge>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={isVi ? 'Xóa lịch sử chat' : 'Clear chat history'}
            onClick={() => {
              void api.petChatClear().then(() => setMessages([]));
            }}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent opacity-60 hover:opacity-100"
            style={{ color: 'inherit' }}
          >
            <Trash2 size={12} />
          </button>
          <button
            type="button"
            aria-label={isVi ? 'Đóng' : 'Close'}
            onClick={onClose}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent opacity-65 hover:opacity-100"
            style={{ color: 'inherit' }}
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* Live 2-way MCP ferro_pet_ask card */}
      {activeAsk ? (
        <div
          className="flex shrink-0 flex-col gap-2 px-3 py-2.5 text-xs"
          style={{
            background: 'var(--fb-primary-container)',
            color: 'var(--fb-on-primary-container)',
            borderBottom: '1px solid var(--fb-card-border)',
          }}
          data-testid="mcp-pet-ask-card"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1 font-semibold">
              <Bot size={12} />
              {activeAsk.agentName}
            </span>
            <button
              type="button"
              onClick={() => void handleAnswerAsk(activeAsk.askId, null, true)}
              className="cursor-pointer border-0 bg-transparent text-[10px] underline opacity-75 hover:opacity-100"
              style={{ color: 'inherit' }}
            >
              {isVi ? 'Bỏ qua' : 'Skip'}
            </button>
          </div>
          <div className="leading-snug">{activeAsk.question}</div>
          {activeAsk.choices.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {activeAsk.choices.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  disabled={answering}
                  onClick={() => void handleAnswerAsk(activeAsk.askId, choice)}
                  className="cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium"
                  style={{
                    background: 'var(--fb-primary)',
                    color: 'var(--fb-on-primary)',
                    border: 'none',
                  }}
                >
                  {choice}
                </button>
              ))}
            </div>
          ) : null}
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={askReplyDraft}
              onChange={(e) => setAskReplyDraft(e.target.value)}
              onCompositionStart={() => { composingRef.current = true; }}
              onCompositionEnd={() => { composingRef.current = false; }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && !composingRef.current && askReplyDraft.trim()) {
                  e.preventDefault();
                  void handleAnswerAsk(activeAsk.askId, askReplyDraft.trim());
                }
              }}
              placeholder={isVi ? 'Hoặc gõ câu trả lời...' : 'Or type a reply...'}
              className="fb-input h-7 flex-1 rounded-lg px-2 text-[11px]"
            />
            <Button
              variant="primary"
              size="sm"
              className="h-7 px-2 text-[11px]"
              disabled={answering || !askReplyDraft.trim()}
              onClick={() => void handleAnswerAsk(activeAsk.askId, askReplyDraft.trim())}
            >
              <Send size={11} />
            </Button>
          </div>
        </div>
      ) : null}

      {/* Messages */}
      <div ref={scrollRef} className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3 text-xs">
        {messages.length === 0 ? (
          <div className="flex flex-col gap-2 py-2 opacity-80">
            <p className="m-0 text-[11px]">
              {isVi
                ? 'Hỏi mình về việc hôm nay, bật Focus, hoặc gõ `/task ...` để tạo thẻ nhanh!'
                : 'Ask about today’s tasks, start Focus, or type `/task ...` to quick-add!'}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {(isVi
                ? ['Hôm nay nên làm gì?', 'Bắt đầu Focus', '/task Review PR mới']
                : ['What should I do today?', 'Start Focus', '/task Review latest PR']
              ).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendMessage(prompt)}
                  className="cursor-pointer rounded-full px-2.5 py-1 text-[10px]"
                  style={{
                    background: 'var(--fb-surface-container)',
                    color: 'var(--fb-on-surface)',
                    border: '1px solid var(--fb-card-border)',
                  }}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === 'user';
            let action: PetChatAction | null = null;
            if (msg.actionJson) {
              try {
                action = JSON.parse(msg.actionJson) as PetChatAction;
              } catch {
                action = null;
              }
            }
            return (
              <div
                key={msg.id}
                className={`flex flex-col gap-1 ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div
                  className="max-w-[88%] whitespace-pre-wrap rounded-2xl px-3 py-1.5 leading-snug"
                  style={{
                    background: isUser ? 'var(--fb-primary)' : 'var(--fb-surface-container)',
                    color: isUser ? 'var(--fb-on-primary)' : 'var(--fb-on-surface)',
                  }}
                >
                  {msg.content}
                </div>
                {action ? (
                  <Button
                    variant="tonal"
                    size="sm"
                    className="h-6 px-2.5 text-[10px]"
                    onClick={() => void handleRunAction(action!)}
                  >
                    <Sparkles size={10} />
                    {action.label}
                  </Button>
                ) : null}
              </div>
            );
          })
        )}
      </div>

      {/* IME-Safe Chat Input */}
      <div
        className="flex shrink-0 items-center gap-1.5 p-2.5"
        style={{ borderTop: '1px solid var(--fb-card-border)' }}
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onCompositionStart={() => { composingRef.current = true; }}
          onCompositionEnd={() => { composingRef.current = false; }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && !composingRef.current) {
              e.preventDefault();
              void sendMessage();
            }
          }}
          placeholder={isVi ? 'Nhắn cho Ferro Pet...' : 'Message Ferro Pet...'}
          className="fb-input h-8 flex-1 rounded-xl px-2.5 text-xs"
        />
        <Button
          variant="primary"
          size="sm"
          className="h-8 px-2.5"
          disabled={sending || !input.trim()}
          onClick={() => void sendMessage()}
        >
          <Send size={13} />
        </Button>
      </div>
    </div>
  );
}
