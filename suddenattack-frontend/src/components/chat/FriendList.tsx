import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageCircle, Send, X } from 'lucide-react';
import { ChatFriend, ChatMessage } from '../../data/mockFriends';
import { useChat } from '../../context/ChatContext';
import { useAuth } from '../../context/AuthContext';
import { UserStatus } from '../../types';
import { paths } from '../../utils/paths';
import { cn } from '../../utils/cn';

const STATUS_META: Record<UserStatus, { label: string; dot: string; text: string }> = {
  online: { label: 'Online', dot: 'bg-emerald-500', text: 'text-emerald-400' },
  'in-game': { label: 'Em partida', dot: 'bg-amber-400', text: 'text-amber-300' },
  offline: { label: 'Offline', dot: 'bg-[#5a5f6b]', text: 'text-[#8B93A7]' },
};

interface SidebarTip {
  label: string;
  status?: UserStatus;
  top: number;
}

type TipHandlers = {
  onMouseEnter: React.MouseEventHandler<HTMLElement>;
  onFocus: React.FocusEventHandler<HTMLElement>;
  onMouseLeave: () => void;
  onBlur: () => void;
};

const SidebarTooltip: React.FC<{ tip: SidebarTip }> = ({ tip }) => {
  const status = tip.status ? STATUS_META[tip.status] : null;
  return (
    <div
      role="tooltip"
      className="sa-chat-tip pointer-events-none fixed right-[80px] z-[60] -translate-y-1/2"
      style={{ top: tip.top }}
    >
      <div className="relative rounded-xl border border-[#232C3A] bg-[#0D1118] px-3.5 py-2 shadow-xl shadow-black/50">
        <p className="font-display text-base leading-tight font-bold uppercase text-white whitespace-nowrap">
          {tip.label}
        </p>
        {status && (
          <p className="mt-0.5 flex items-center gap-1.5 text-[10px] font-mono font-semibold uppercase tracking-wider whitespace-nowrap">
            <span className={cn('w-1.5 h-1.5 rounded-full', status.dot)} aria-hidden />
            <span className={status.text}>{status.label}</span>
          </p>
        )}
        <span
          className="absolute top-1/2 -right-[5px] -translate-y-1/2 w-2.5 h-2.5 rotate-45 border-t border-r border-[#232C3A] bg-[#0D1118]"
          aria-hidden
        />
      </div>
    </div>
  );
};

const FriendAvatarButton: React.FC<
  {
    friend: ChatFriend;
    active?: boolean;
    onClick: () => void;
  } & TipHandlers
> = ({ friend, active, onClick, ...tipHandlers }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={friend.nickname}
    {...tipHandlers}
    className="relative w-11 h-11 shrink-0 rounded-full transition-transform hover:scale-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E31B23]/60 focus-visible:ring-offset-2 focus-visible:ring-offset-[#14161c]"
  >
    <span
      className={cn(
        'block w-full h-full rounded-full overflow-hidden',
        active ? 'ring-2 ring-[#E31B23]' : 'ring-1 ring-[#2a2e38]'
      )}
    >
      <img src={friend.avatar} alt="" className="w-full h-full object-cover" />
    </span>
    <span
      className={cn(
        'absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-[2.5px] border-[#14161c]',
        STATUS_META[friend.status].dot
      )}
      aria-hidden
    />
  </button>
);

const ChatWindow: React.FC<{
  friend: ChatFriend;
  messages: ChatMessage[];
  /** Ausente quando o contato não tem perfil na plataforma */
  profileHref?: string;
  onClose: () => void;
  onSend: (text: string) => void;
}> = ({ friend, messages, profileHref, onClose, onSend }) => {
  const [draft, setDraft] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, friend.id]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    onSend(text);
    setDraft('');
  };

  const status = STATUS_META[friend.status];

  return (
    <div
      role="dialog"
      aria-label={`Chat com ${friend.nickname}`}
      className="sa-chat-window fixed right-3 lg:right-[80px] bottom-4 z-50 w-[calc(100vw-24px)] max-w-[380px] h-[520px] max-h-[75vh] flex flex-col overflow-hidden rounded-2xl border border-[#1D2633] bg-[#0B0F15]"
    >
      <div className="relative shrink-0 px-4 py-3.5 border-b border-[#1D2633] bg-gradient-to-br from-[#151B25] via-[#0F141C] to-[#0B0F15]">
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#E31B23] to-transparent"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute -top-10 -left-6 w-40 h-24 rounded-full bg-[#E31B23]/15 blur-2xl"
          aria-hidden
        />
        <div className="relative flex items-center gap-3">
          <div className="relative shrink-0">
            {profileHref ? (
              <Link
                to={profileHref}
                className="block w-11 h-11 rounded-full p-[2px] bg-gradient-to-br from-[#E31B23] to-[#7a0d12] transition-transform hover:scale-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E31B23]/60"
                aria-label={`Ver perfil de ${friend.nickname}`}
                tabIndex={-1}
              >
                <img
                  src={friend.avatar}
                  alt=""
                  className="w-full h-full rounded-full object-cover bg-[#0B0F15]"
                />
              </Link>
            ) : (
              <div className="w-11 h-11 rounded-full p-[2px] bg-gradient-to-br from-[#E31B23] to-[#7a0d12]">
                <img
                  src={friend.avatar}
                  alt={friend.nickname}
                  className="w-full h-full rounded-full object-cover bg-[#0B0F15]"
                />
              </div>
            )}
            <span
              className={cn(
                'absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-[2.5px] border-[#121821]',
                status.dot
              )}
              aria-hidden
            />
          </div>
          <div className="min-w-0 flex-1">
            {profileHref ? (
              <Link
                to={profileHref}
                className="block w-fit max-w-full font-display text-lg leading-tight font-bold uppercase text-white truncate underline-offset-4 decoration-[#E31B23] hover:text-[#ff4d55] hover:underline focus:outline-none focus-visible:underline transition-colors"
                title={`Ver perfil de ${friend.nickname}`}
              >
                {friend.nickname}
              </Link>
            ) : (
              <p className="font-display text-lg leading-tight font-bold uppercase text-white truncate">
                {friend.nickname}
              </p>
            )}
            <p className="flex items-center gap-1.5 text-[11px] font-mono font-semibold uppercase tracking-wider">
              <span className={cn('w-1.5 h-1.5 rounded-full', status.dot)} aria-hidden />
              <span className={status.text}>{status.label}</span>
              <span className="text-[#3a4352]">·</span>
              <span className="text-[#8B93A7] normal-case tracking-normal font-sans font-normal truncate">
                {friend.name}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 shrink-0 flex items-center justify-center rounded-xl border border-[#232C3A] bg-[#0B0F15]/70 text-[#9298A5] hover:text-white hover:border-[#E31B23]/60 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E31B23]/50"
            aria-label="Fechar chat"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="sa-chat-body flex-1 overflow-y-auto px-4 py-4">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-3 px-6">
            <div className="w-14 h-14 rounded-2xl border border-[#E31B23]/30 bg-[#E31B23]/10 flex items-center justify-center">
              <MessageCircle className="w-6 h-6 text-[#E31B23]" aria-hidden />
            </div>
            <div className="space-y-1">
              <p className="font-display text-base font-bold uppercase text-white">
                Nenhuma mensagem ainda
              </p>
              <p className="text-sm text-[#8B93A7]">
                Mande um salve para{' '}
                {profileHref ? (
                  <Link
                    to={profileHref}
                    className="text-white font-semibold underline-offset-4 decoration-[#E31B23] hover:text-[#ff4d55] hover:underline"
                  >
                    {friend.nickname}
                  </Link>
                ) : (
                  <span className="text-white font-semibold">{friend.nickname}</span>
                )}
                !
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-3 py-1" aria-hidden>
              <span className="flex-1 h-px bg-[#1D2633]" />
              <span className="text-[10px] font-mono font-bold uppercase tracking-[0.2em] text-[#5e6878]">
                Hoje
              </span>
              <span className="flex-1 h-px bg-[#1D2633]" />
            </div>
            {messages.map((msg, index) => {
              const mine = msg.fromId === 'me';
              const showAvatar = !mine && messages[index + 1]?.fromId !== msg.fromId;
              return (
                <div
                  key={msg.id}
                  className={cn('flex items-end gap-2', mine ? 'justify-end' : 'justify-start')}
                >
                  {!mine && (
                    <div className="w-7 h-7 shrink-0">
                      {showAvatar &&
                        (profileHref ? (
                          <Link
                            to={profileHref}
                            title={`Ver perfil de ${friend.nickname}`}
                            aria-label={`Ver perfil de ${friend.nickname}`}
                            className="block rounded-full transition-transform hover:scale-110"
                          >
                            <img
                              src={friend.avatar}
                              alt=""
                              className="w-7 h-7 rounded-full object-cover ring-1 ring-[#232C3A]"
                            />
                          </Link>
                        ) : (
                          <img
                            src={friend.avatar}
                            alt=""
                            className="w-7 h-7 rounded-full object-cover ring-1 ring-[#232C3A]"
                          />
                        ))}
                    </div>
                  )}
                  <div
                    className={cn(
                      'max-w-[78%] px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed break-words',
                      mine
                        ? 'rounded-br-md bg-gradient-to-br from-[#E31B23] to-[#B3141B] text-white shadow-lg shadow-[#E31B23]/15'
                        : 'rounded-bl-md bg-[#151B25] border border-[#232C3A] text-[#E4E7EC]'
                    )}
                  >
                    <p>{msg.text}</p>
                    <span
                      className={cn(
                        'block text-[10px] font-mono mt-1 text-right',
                        mine ? 'text-white/70' : 'text-[#7A8496]'
                      )}
                    >
                      {msg.time}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={submit}
        className="shrink-0 border-t border-[#1D2633] bg-[#0D1118] p-3 flex items-center gap-2"
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={`Mensagem para ${friend.nickname}...`}
          maxLength={500}
          aria-label="Mensagem"
          className="flex-1 min-w-0 h-11 rounded-xl bg-[#0B0F15] border border-[#232C3A] px-4 text-sm text-white placeholder:text-[#5e6878] focus:outline-none focus:border-[#E31B23]/70 focus:ring-2 focus:ring-[#E31B23]/20 transition-colors"
        />
        <button
          type="submit"
          className="w-11 h-11 shrink-0 flex items-center justify-center rounded-xl bg-[#E31B23] text-white shadow-lg shadow-[#E31B23]/25 hover:bg-[#ff2a32] transition-colors disabled:opacity-40 disabled:shadow-none disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E31B23]/50"
          disabled={!draft.trim()}
          aria-label="Enviar"
        >
          <Send className="w-[18px] h-[18px]" />
        </button>
      </form>
    </div>
  );
};

export const FriendList: React.FC = () => {
  const { contacts, activeContact, messages, toggleChat, closeChat, sendMessage } = useChat();
  const { users } = useAuth();

  const profileHrefFor = (contact: ChatFriend) => {
    const user =
      users.find((u) => u.id === (contact.userId ?? contact.id)) ??
      users.find((u) => u.nickname.toLowerCase() === contact.nickname.toLowerCase());
    return user ? paths.player(user.id) : undefined;
  };
  const [tip, setTip] = useState<SidebarTip | null>(null);

  const hideTip = () => setTip(null);

  const tipHandlers = (label: string, status?: UserStatus): TipHandlers => {
    const show = (e: React.SyntheticEvent<HTMLElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      setTip({ label, status, top: rect.top + rect.height / 2 });
    };
    return { onMouseEnter: show, onFocus: show, onMouseLeave: hideTip, onBlur: hideTip };
  };

  return (
    <>
      <aside
        className="friend-list hidden lg:flex fixed top-0 right-0 z-40 w-[68px] h-screen flex-col items-center gap-3 py-4 border-l border-[#1a1d24] bg-[#14161c] overflow-y-auto"
        aria-label="Lista de amigos"
        onScroll={hideTip}
      >
        <button
          type="button"
          onClick={closeChat}
          className="w-11 h-11 rounded-full bg-[#1c1f28] border border-[#2a2e38] flex items-center justify-center text-white hover:border-[#E31B23]/60 transition-colors shrink-0"
          aria-label="Conversas"
          {...tipHandlers('Conversas')}
        >
          <MessageCircle className="w-5 h-5" />
        </button>

        <div className="w-8 h-px bg-[#272B35] shrink-0" />

        <div className="flex flex-col items-center gap-3 pb-4">
          {contacts.map((friend) => (
            <FriendAvatarButton
              key={friend.id}
              friend={friend}
              active={activeContact?.id === friend.id}
              onClick={() => toggleChat(friend.id)}
              {...tipHandlers(friend.nickname, friend.status)}
            />
          ))}
        </div>
      </aside>

      {tip && <SidebarTooltip tip={tip} />}

      {activeContact && (
        <ChatWindow
          friend={activeContact}
          messages={messages}
          profileHref={profileHrefFor(activeContact)}
          onClose={closeChat}
          onSend={sendMessage}
        />
      )}
    </>
  );
};
