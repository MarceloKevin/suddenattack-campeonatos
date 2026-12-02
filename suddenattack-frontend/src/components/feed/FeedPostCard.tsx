import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  Crosshair,
  Flag,
  Heart,
  Link2,
  MessageCircle,
  MoreHorizontal,
  Share2,
  Shield,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { FeedPost, IN_GAME_ROLE_LABELS, User } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useFeed } from '../../context/FeedContext';
import { Modal } from '../ui/Modal';
import { formatFullDateTime, formatRelativeTime } from '../../utils/relativeTime';
import { paths } from '../../utils/paths';
import { cn } from '../../utils/cn';
import { FeedGallery, FeedLightbox } from './FeedGallery';
import { FeedPoll } from './FeedPoll';
import { FeedComments } from './FeedComments';
import { FeedRichText } from './FeedRichText';
import { FeedLinkCard } from './FeedLinkCard';

const TEXT_PREVIEW = 320;

interface FeedPostCardProps {
  post: FeedPost;
  highlighted?: boolean;
  onToast: (text: string, ok?: boolean) => void;
  onReport: (user: User) => void;
}

export const FeedPostCard: React.FC<FeedPostCardProps> = ({ post, highlighted, onToast, onReport }) => {
  const { currentUser, users, teams } = useAuth();
  const { toggleLikePost, votePoll, deletePost } = useFeed();
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentsExpanded, setCommentsExpanded] = useState(false);
  const [textExpanded, setTextExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [likeBurst, setLikeBurst] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const commentInputRef = useRef<HTMLTextAreaElement>(null);
  const focusCommentOnOpen = useRef(false);

  const author = users.find((u) => u.id === post.authorId);
  const team = author?.teamId ? teams.find((t) => t.id === author.teamId) : undefined;
  const role =
    author?.inGameRole ?? team?.members.find((m) => m.userId === author?.id)?.inGameRole;
  const isOwn = currentUser?.id === post.authorId;
  const canDelete = isOwn || Boolean(currentUser?.isAdmin);
  const liked = Boolean(currentUser && post.likedBy.includes(currentUser.id));
  const likeCount = post.likedBy.length;
  const commentCount = post.comments.length;
  const longText = post.text.length > TEXT_PREVIEW;
  const shownText =
    longText && !textExpanded ? `${post.text.slice(0, TEXT_PREVIEW).trimEnd()}…` : post.text;

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (commentsOpen && focusCommentOnOpen.current) {
      focusCommentOnOpen.current = false;
      commentInputRef.current?.focus();
    }
  }, [commentsOpen]);

  const handleLike = () => {
    const result = toggleLikePost(post.id);
    if (!result.ok) {
      if (result.message) onToast(result.message, false);
      return;
    }
    if (!liked) {
      setLikeBurst(true);
      window.setTimeout(() => setLikeBurst(false), 450);
    }
  };

  const openComments = (focus: boolean) => {
    if (focus && commentsOpen) {
      commentInputRef.current?.focus();
      return;
    }
    focusCommentOnOpen.current = focus;
    setCommentsOpen((open) => (focus ? true : !open));
  };

  const copyLink = async () => {
    setMenuOpen(false);
    const url = `${window.location.origin}/feed?post=${post.id}`;
    try {
      await navigator.clipboard.writeText(url);
      onToast('Link do post copiado');
    } catch {
      onToast('Não foi possível copiar o link', false);
    }
  };

  return (
    <article
      id={`post-${post.id}`}
      className={cn('sa-feed-card sa-feed-post', highlighted && 'is-highlighted')}
      aria-label={`Post de ${author?.nickname ?? 'jogador'}`}
    >
      <header className="sa-feed-post__head">
        <Link to={paths.player(post.authorId)} className="sa-feed-post__avatar-link">
          <img
            src={author?.avatar}
            alt={author?.nickname ?? 'Jogador'}
            className="sa-feed-avatar sa-feed-avatar--md"
          />
        </Link>
        <div className="sa-feed-post__meta">
          <div className="sa-feed-post__line">
            <Link to={paths.player(post.authorId)} className="sa-feed-post__nick">
              {author?.nickname ?? 'Jogador removido'}
            </Link>
            {team && (
              <Link to={paths.team(team.id)} className="sa-feed-post__team" title={team.name}>
                [{team.tag}]
              </Link>
            )}
            {author?.isAdmin && (
              <span className="sa-feed-chip is-staff">
                <Shield aria-hidden />
                Staff
              </span>
            )}
          </div>
          <div className="sa-feed-post__sub">
            {role && (
              <span className="sa-feed-post__role">
                <Crosshair aria-hidden />
                {IN_GAME_ROLE_LABELS[role]}
              </span>
            )}
            <time dateTime={post.createdAt} title={formatFullDateTime(post.createdAt)}>
              {formatRelativeTime(post.createdAt)}
            </time>
          </div>
        </div>

        <div className="sa-feed-post__menu" ref={menuRef}>
          <button
            type="button"
            className="sa-feed-icon-btn"
            onClick={() => setMenuOpen((open) => !open)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="Opções do post"
          >
            <MoreHorizontal aria-hidden />
          </button>
          {menuOpen && (
            <div className="sa-feed-menu" role="menu">
              <button type="button" role="menuitem" className="sa-feed-menu__item" onClick={copyLink}>
                <Link2 aria-hidden />
                Copiar link
              </button>
              {!isOwn && author && (
                <Link
                  to={paths.player(author.id)}
                  role="menuitem"
                  className="sa-feed-menu__item"
                  onClick={() => setMenuOpen(false)}
                >
                  <UserIcon aria-hidden />
                  Ver perfil
                </Link>
              )}
              {!isOwn && author && currentUser && (
                <button
                  type="button"
                  role="menuitem"
                  className="sa-feed-menu__item"
                  onClick={() => {
                    setMenuOpen(false);
                    onReport(author);
                  }}
                >
                  <Flag aria-hidden />
                  Denunciar jogador
                </button>
              )}
              {canDelete && (
                <button
                  type="button"
                  role="menuitem"
                  className="sa-feed-menu__item is-danger"
                  onClick={() => {
                    setMenuOpen(false);
                    setConfirmDelete(true);
                  }}
                >
                  <Trash2 aria-hidden />
                  Excluir post
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {post.text && (
        <div className="sa-feed-post__body">
          <FeedRichText text={shownText} className="sa-feed-post__text" />
          {longText && (
            <button
              type="button"
              className="sa-feed-link-btn"
              onClick={() => setTextExpanded((v) => !v)}
            >
              {textExpanded ? 'Ver menos' : 'Ver mais'}
            </button>
          )}
        </div>
      )}

      {post.poll && (
        <FeedPoll
          poll={post.poll}
          currentUserId={currentUser?.id}
          onVote={(optionId) => {
            const result = votePoll(post.id, optionId);
            if (!result.ok && result.message) onToast(result.message, false);
          }}
        />
      )}

      {post.images.length > 0 && <FeedGallery images={post.images} onOpen={setLightboxIndex} />}

      {post.link && (
        <div className="sa-feed-post__link">
          <FeedLinkCard link={post.link} />
        </div>
      )}

      {(likeCount > 0 || commentCount > 0) && (
        <div className="sa-feed-post__stats">
          {likeCount > 0 ? (
            <span className="sa-feed-post__likes">
              <span className="sa-feed-post__likes-icon">
                <Heart aria-hidden />
              </span>
              {liked
                ? likeCount === 1
                  ? 'Você curtiu'
                  : `Você e mais ${likeCount - 1}`
                : `${likeCount} ${likeCount === 1 ? 'curtida' : 'curtidas'}`}
            </span>
          ) : (
            <span />
          )}
          {commentCount > 0 && (
            <button type="button" className="sa-feed-link-btn is-muted" onClick={() => openComments(false)}>
              {commentCount} {commentCount === 1 ? 'comentário' : 'comentários'}
            </button>
          )}
        </div>
      )}

      <div className="sa-feed-post__actions">
        <button
          type="button"
          className={cn('sa-feed-action', liked && 'is-liked', likeBurst && 'is-burst')}
          onClick={handleLike}
          aria-pressed={liked}
        >
          <Heart aria-hidden />
          Curtir
        </button>
        <button
          type="button"
          className={cn('sa-feed-action', commentsOpen && 'is-active')}
          onClick={() => openComments(true)}
          aria-expanded={commentsOpen}
        >
          <MessageCircle aria-hidden />
          Comentar
        </button>
        <button type="button" className="sa-feed-action" onClick={copyLink}>
          <Share2 aria-hidden />
          Compartilhar
        </button>
      </div>

      {commentsOpen && (
        <FeedComments
          ref={commentInputRef}
          post={post}
          expanded={commentsExpanded}
          onExpand={() => setCommentsExpanded(true)}
          onToast={onToast}
        />
      )}

      {lightboxIndex !== null && (
        <FeedLightbox
          images={post.images}
          index={lightboxIndex}
          caption={post.text.slice(0, 80)}
          onChange={setLightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}

      {createPortal(
        <Modal isOpen={confirmDelete} onClose={() => setConfirmDelete(false)} title="EXCLUIR POST">
          <div className="space-y-5">
            <p className="text-sm text-[#B8BEC9] leading-relaxed">
              Tem certeza que deseja excluir este post? Curtidas, comentários e votos também serão
              removidos. Essa ação não pode ser desfeita.
            </p>
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                className="sa-feed-btn sa-feed-btn--ghost"
                onClick={() => setConfirmDelete(false)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="sa-feed-btn sa-feed-btn--danger"
                onClick={() => {
                  const result = deletePost(post.id);
                  setConfirmDelete(false);
                  onToast(result.ok ? 'Post excluído' : result.message ?? 'Erro ao excluir', result.ok);
                }}
              >
                <Trash2 aria-hidden />
                Excluir post
              </button>
            </div>
          </div>
        </Modal>,
        document.body
      )}
    </article>
  );
};
