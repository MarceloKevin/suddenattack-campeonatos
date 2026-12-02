import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { FeedLink, FeedPost } from '../types';
import { buildMockFeed } from '../data/mockFeed';
import { useAuth } from './AuthContext';

export const FEED_TEXT_MAX = 1000;
export const FEED_COMMENT_MAX = 500;
export const FEED_IMAGES_MAX = 4;
export const FEED_POLL_OPTIONS_MIN = 2;
export const FEED_POLL_OPTIONS_MAX = 4;
export const FEED_POLL_OPTION_MAX = 40;

export interface NewFeedPost {
  text: string;
  images: string[];
  poll?: { options: string[]; durationHours: number };
  link?: FeedLink;
}

type Result = { ok: boolean; message?: string };

interface FeedContextType {
  posts: FeedPost[];
  createPost: (data: NewFeedPost) => Result & { postId?: string };
  deletePost: (postId: string) => Result;
  toggleLikePost: (postId: string) => Result;
  votePoll: (postId: string, optionId: string) => Result;
  addComment: (postId: string, text: string, parentId?: string) => Result;
  deleteComment: (postId: string, commentId: string) => Result;
  toggleLikeComment: (postId: string, commentId: string) => Result;
}

const FeedContext = createContext<FeedContextType | undefined>(undefined);

const LOGIN_REQUIRED: Result = { ok: false, message: 'Faça login para interagir no feed.' };

const toggleId = (ids: string[], id: string) =>
  ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];

const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export const FeedProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser } = useAuth();
  const [posts, setPosts] = useState<FeedPost[]>(buildMockFeed);
  const userId = currentUser?.id;

  const updatePost = useCallback((postId: string, fn: (post: FeedPost) => FeedPost) => {
    setPosts((prev) => prev.map((p) => (p.id === postId ? fn(p) : p)));
  }, []);

  const createPost = useCallback<FeedContextType['createPost']>(
    (data) => {
      if (!userId) return LOGIN_REQUIRED;
      const text = data.text.trim();
      const pollOptions = data.poll?.options.map((o) => o.trim()).filter(Boolean) ?? [];
      if (data.poll && pollOptions.length < FEED_POLL_OPTIONS_MIN) {
        return { ok: false, message: `A enquete precisa de pelo menos ${FEED_POLL_OPTIONS_MIN} opções.` };
      }
      if (data.poll && !text) {
        return { ok: false, message: 'Escreva a pergunta da enquete no texto do post.' };
      }
      if (!text && data.images.length === 0 && !data.link) {
        return { ok: false, message: 'Escreva algo, adicione uma imagem ou um link.' };
      }
      if (text.length > FEED_TEXT_MAX) {
        return { ok: false, message: `O texto pode ter no máximo ${FEED_TEXT_MAX} caracteres.` };
      }

      const post: FeedPost = {
        id: uid('post'),
        authorId: userId,
        text,
        images: data.images.slice(0, FEED_IMAGES_MAX),
        link: data.link,
        poll: data.poll
          ? {
              options: pollOptions.slice(0, FEED_POLL_OPTIONS_MAX).map((option, index) => ({
                id: `${uid('opt')}-${index}`,
                text: option.slice(0, FEED_POLL_OPTION_MAX),
                voterIds: [],
              })),
              endsAt: new Date(Date.now() + data.poll.durationHours * 3_600_000).toISOString(),
            }
          : undefined,
        likedBy: [],
        comments: [],
        createdAt: new Date().toISOString(),
      };
      setPosts((prev) => [post, ...prev]);
      return { ok: true, postId: post.id };
    },
    [userId]
  );

  const deletePost = useCallback<FeedContextType['deletePost']>(
    (postId) => {
      if (!userId) return LOGIN_REQUIRED;
      const post = posts.find((p) => p.id === postId);
      if (!post) return { ok: false, message: 'Post não encontrado.' };
      if (post.authorId !== userId && !currentUser?.isAdmin) {
        return { ok: false, message: 'Você só pode excluir os seus próprios posts.' };
      }
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      return { ok: true };
    },
    [userId, posts, currentUser?.isAdmin]
  );

  const toggleLikePost = useCallback<FeedContextType['toggleLikePost']>(
    (postId) => {
      if (!userId) return LOGIN_REQUIRED;
      updatePost(postId, (p) => ({ ...p, likedBy: toggleId(p.likedBy, userId) }));
      return { ok: true };
    },
    [userId, updatePost]
  );

  const votePoll = useCallback<FeedContextType['votePoll']>(
    (postId, optionId) => {
      if (!userId) return LOGIN_REQUIRED;
      const post = posts.find((p) => p.id === postId);
      if (!post?.poll) return { ok: false, message: 'Enquete não encontrada.' };
      if (new Date(post.poll.endsAt).getTime() <= Date.now()) {
        return { ok: false, message: 'Esta enquete já foi encerrada.' };
      }
      if (post.poll.options.some((o) => o.voterIds.includes(userId))) {
        return { ok: false, message: 'Você já votou nesta enquete.' };
      }
      updatePost(postId, (p) =>
        p.poll
          ? {
              ...p,
              poll: {
                ...p.poll,
                options: p.poll.options.map((o) =>
                  o.id === optionId ? { ...o, voterIds: [...o.voterIds, userId] } : o
                ),
              },
            }
          : p
      );
      return { ok: true };
    },
    [userId, posts, updatePost]
  );

  const addComment = useCallback<FeedContextType['addComment']>(
    (postId, rawText, parentId) => {
      if (!userId) return LOGIN_REQUIRED;
      const text = rawText.trim();
      if (!text) return { ok: false, message: 'Escreva um comentário.' };
      if (text.length > FEED_COMMENT_MAX) {
        return { ok: false, message: `O comentário pode ter no máximo ${FEED_COMMENT_MAX} caracteres.` };
      }
      let rootId: string | undefined;
      if (parentId) {
        const parent = posts.find((p) => p.id === postId)?.comments.find((c) => c.id === parentId);
        if (!parent) return { ok: false, message: 'O comentário que você está respondendo foi removido.' };
        rootId = parent.parentId ?? parent.id;
      }
      updatePost(postId, (p) => ({
        ...p,
        comments: [
          ...p.comments,
          {
            id: uid('c'),
            authorId: userId,
            parentId: rootId,
            text,
            createdAt: new Date().toISOString(),
            likedBy: [],
          },
        ],
      }));
      return { ok: true };
    },
    [userId, posts, updatePost]
  );

  const deleteComment = useCallback<FeedContextType['deleteComment']>(
    (postId, commentId) => {
      if (!userId) return LOGIN_REQUIRED;
      const post = posts.find((p) => p.id === postId);
      const comment = post?.comments.find((c) => c.id === commentId);
      if (!post || !comment) return { ok: false, message: 'Comentário não encontrado.' };
      const canDelete =
        comment.authorId === userId || post.authorId === userId || Boolean(currentUser?.isAdmin);
      if (!canDelete) return { ok: false, message: 'Você não pode excluir este comentário.' };
      updatePost(postId, (p) => ({
        ...p,
        comments: p.comments.filter((c) => c.id !== commentId && c.parentId !== commentId),
      }));
      return { ok: true };
    },
    [userId, posts, currentUser?.isAdmin, updatePost]
  );

  const toggleLikeComment = useCallback<FeedContextType['toggleLikeComment']>(
    (postId, commentId) => {
      if (!userId) return LOGIN_REQUIRED;
      updatePost(postId, (p) => ({
        ...p,
        comments: p.comments.map((c) =>
          c.id === commentId ? { ...c, likedBy: toggleId(c.likedBy, userId) } : c
        ),
      }));
      return { ok: true };
    },
    [userId, updatePost]
  );

  const value = useMemo<FeedContextType>(
    () => ({
      posts,
      createPost,
      deletePost,
      toggleLikePost,
      votePoll,
      addComment,
      deleteComment,
      toggleLikeComment,
    }),
    [posts, createPost, deletePost, toggleLikePost, votePoll, addComment, deleteComment, toggleLikeComment]
  );

  return <FeedContext.Provider value={value}>{children}</FeedContext.Provider>;
};

export const useFeed = () => {
  const context = useContext(FeedContext);
  if (!context) {
    throw new Error('useFeed must be used within a FeedProvider');
  }
  return context;
};
