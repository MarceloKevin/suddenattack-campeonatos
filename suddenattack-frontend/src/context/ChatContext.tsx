import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { ChatFriend, ChatMessage, MOCK_CHAT_SEED, MOCK_FRIENDS } from '../data/mockFriends';

interface ChatContextType {
  contacts: ChatFriend[];
  activeContact: ChatFriend | null;
  messages: ChatMessage[];
  /** Abre a conversa; contatos fora da lista de amigos entram no topo da barra lateral */
  openChatWith: (contact: ChatFriend) => void;
  toggleChat: (contactId: string) => void;
  closeChat: () => void;
  sendMessage: (text: string) => void;
}

const ChatContext = createContext<ChatContextType | undefined>(undefined);

const sameNickname = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const ChatProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [contacts, setContacts] = useState<ChatFriend[]>(MOCK_FRIENDS);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [chats, setChats] = useState<Record<string, ChatMessage[]>>(() => ({ ...MOCK_CHAT_SEED }));

  const openChatWith = useCallback(
    (contact: ChatFriend) => {
      const existing = contacts.find(
        (c) => c.id === contact.id || sameNickname(c.nickname, contact.nickname)
      );
      if (existing) {
        setActiveId(existing.id);
        return;
      }
      setContacts((prev) => [contact, ...prev]);
      setActiveId(contact.id);
    },
    [contacts]
  );

  const toggleChat = useCallback((contactId: string) => {
    setActiveId((prev) => (prev === contactId ? null : contactId));
  }, []);

  const closeChat = useCallback(() => setActiveId(null), []);

  const sendMessage = useCallback(
    (text: string) => {
      if (!activeId) return;
      const now = new Date();
      const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const message: ChatMessage = { id: `msg-${Date.now()}`, fromId: 'me', text, time };
      setChats((prev) => ({ ...prev, [activeId]: [...(prev[activeId] ?? []), message] }));
    },
    [activeId]
  );

  const value = useMemo<ChatContextType>(() => {
    const activeContact = contacts.find((c) => c.id === activeId) ?? null;
    return {
      contacts,
      activeContact,
      messages: activeContact ? chats[activeContact.id] ?? [] : [],
      openChatWith,
      toggleChat,
      closeChat,
      sendMessage,
    };
  }, [contacts, activeId, chats, openChatWith, toggleChat, closeChat, sendMessage]);

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
};

export const useChat = () => {
  const context = useContext(ChatContext);
  if (!context) {
    throw new Error('useChat must be used within a ChatProvider');
  }
  return context;
};
