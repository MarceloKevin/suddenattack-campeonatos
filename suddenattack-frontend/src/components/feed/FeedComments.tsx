import { forwardRef, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CornerDownRight, Heart, Send, X } from 'lucide-react';
import { FeedComment, FeedPost, User } from '../../types';
import { FEED_COMMENT_MAX, useFeed } from '../../context/FeedContext';
import { useAuth } from '../../context/AuthContext';
import { formatFullDateTime, formatRelativeTime } from '../../utils/relativeTime';
import { paths } from '../../utils/paths';
import { cn } from '../../utils/cn';
import { FeedRichText } from './FeedRichText';

const COLLAPSED_THREADS = 2;
const COLLAPSED_REPLIES = 2;

interface CommentInputProps {
  id: string;
  avatar: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel?: () => void;
  compact?: boolean;
}

const CommentInput = forwardRef<HTMLTextAreaElement, CommentInputProps>(
  ({ id, avatar, value, placeholder, onChange, onSubmit, onCancel, compact }, ref) => {
    const localRef = useRef<HTMLTextAreaElement | null>(null);

    useEffect(() => {
      const el = localRef.current;
      if (!el) return;
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    }, [value]);

    return (
      <form
        className={cn('sa-feed-comment-form', compact && 'is-compact')}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <img src={avatar} alt="" className="sa-feed-avatar sa-feed-avatar--sm" />
        <div className="sa-feed-comment-form__field">
          <label htmlFor={id} className="sr-only">
            {placeholder}
          </label>
          <textarea
            id={id}
            ref={(el) => {
              localRef.current = el;
              if (typeof ref === 'function') ref(el);
              else if (ref) ref.current = el;
            }}
            rows={1}
            value={value}
            maxLength={FEED_COMMENT_MAX}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                onSubmit();
              } else if (e.key === 'Escape' && onCancel) {
                e.preventDefault();
                onCancel();
              }
            }}
            placeholder={placeholder}
            className="sa-feed-comment-form__input"
          />
          <button
            type="submit"
            className="sa-feed-comment-form__send"
            disabled={!value.trim()}
            aria-label="Enviar"
          >
            <Send aria-hidden />
          </button>
        </div>
      </form>
    );
  }
);

CommentInput.displayName = 'CommentInput';

interface FeedCommentsProps {
  post: FeedPost;
  expanded: boolean;
  onExpand: () => void;
  onToast: (text: string, ok?: boolean) => void;
}

type ReplyTarget = { rootId: string; commentId: string; nickname: string };

export const FeedComments = forwardRef<HTMLTextAreaElement, FeedCommentsProps>(
  ({ post, expanded, onExpand, onToast }, inputRef) => {
    const { currentUser, users } = useAuth();
    const { addComment, deleteComment, toggleLikeComment } = useFeed();
    const [draft, setDraft] = useState('');
    const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null);
    const [replyDraft, setReplyDraft] = useState('');
    const [openThreads, setOpenThreads] = useState<Set<string>>(() => new Set());
    const [confirmId, setConfirmId] = useState<string | null>(null);
    const replyInputRef = useRef<HTMLTextAreaElement>(null);

    const findUser = (id: string): User | undefined => users.find((u) => u.id === id);
    const roots = post.comments.filter((c) => !c.parentId);
    const repliesOf = (rootId: string) => post.comments.filter((c) => c.parentId === rootId);
    const visibleRoots = expanded ? roots : roots.slice(-COLLAPSED_THREADS);
    const hiddenRoots = roots.length - visibleRoots.length;

    useEffect(() => {
      if (!replyTo) return;
      const el = replyInputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }, [replyTo]);

    const openThread = (rootId: string) =>
      setOpenThreads((prev) => (prev.has(rootId) ? prev : new Set(prev).add(rootId)));

    const startReply = (comment: FeedComment) => {
      const author = findUser(comment.authorId);
      const rootId = comment.parentId ?? comment.id;
      const nickname = author?.nickname ?? 'jogador';
      const mention = author && comment.authorId !== currentUser?.id ? `@${author.nickname} ` : '';
      setReplyTo({ rootId, commentId: comment.id, nickname });
      setReplyDraft(mention);
      openThread(rootId);
    };

    const cancelReply = () => {
      setReplyTo(null);
      setReplyDraft('');
    };

    const submitComment = () => {
      const result = addComment(post.id, draft);
      if (!result.ok) {
        if (result.message) onToast(result.message, false);
        return;
      }
      setDraft('');
    };

    const submitReply = () => {
      if (!replyTo) return;
      const result = addComment(post.id, replyDraft, replyTo.commentId);
      if (!result.ok) {
        if (result.message) onToast(result.message, false);
        return;
      }
      openThread(replyTo.rootId);
      cancelReply();
    };

    const renderComment = (comment: FeedComment, isReply: boolean) => {
      const author = findUser(comment.authorId);
      const liked = Boolean(currentUser && comment.likedBy.includes(currentUser.id));
      const canDelete =
        Boolean(currentUser) &&
        (comment.authorId === currentUser?.id ||
          post.authorId === currentUser?.id ||
          Boolean(currentUser?.isAdmin));
      const replyCount = isReply ? 0 : repliesOf(comment.id).length;

      return (
        <div className={cn('sa-feed-comment', isReply && 'is-reply')}>
          <Link to={paths.player(comment.authorId)} className="shrink-0">
            <img
              src={author?.avatar}
              alt={author?.nickname ?? 'Jogador'}
              className={cn('sa-feed-avatar', isReply ? 'sa-feed-avatar--xs' : 'sa-feed-avatar--sm')}
            />
          </Link>
          <div className="sa-feed-comment__main">
            <div className="sa-feed-comment__bubble">
              <div className="sa-feed-comment__head">
                <Link to={paths.player(comment.authorId)} className="sa-feed-comment__nick">
                  {author?.nickname ?? 'Jogador removido'}
                </Link>
                {comment.authorId === post.authorId && (
                  <span className="sa-feed-chip is-author">Autor</span>
                )}
              </div>
              <FeedRichText text={comment.text} className="sa-feed-comment__text" />
            </div>
            <div className="sa-feed-comment__actions">
              <time dateTime={comment.createdAt} title={formatFullDateTime(comment.createdAt)}>
                {formatRelativeTime(comment.createdAt)}
              </time>
              <button
                type="button"
                className={cn('sa-feed-comment__action', liked && 'is-liked')}
                onClick={() => {
                  const result = toggleLikeComment(post.id, comment.id);
                  if (!result.ok && result.message) onToast(result.message, false);
                }}
                aria-pressed={liked}
              >
                <Heart aria-hidden />
                {comment.likedBy.length > 0 ? comment.likedBy.length : 'Curtir'}
              </button>
              {currentUser && (
                <button
                  type="button"
                  className={cn(
                    'sa-feed-comment__action',
                    replyTo?.commentId === comment.id && 'is-active'
                  )}
                  onClick={() => startReply(comment)}
                >
                  Responder
                </button>
              )}
              {canDelete &&
                (confirmId === comment.id ? (
                  <span className="sa-feed-comment__confirm">
                    {replyCount > 0
                      ? `Excluir com ${replyCount} ${replyCount === 1 ? 'resposta' : 'respostas'}?`
                      : 'Excluir?'}
                    <button
                      type="button"
                      className="sa-feed-comment__action is-danger"
                      onClick={() => {
                        deleteComment(post.id, comment.id);
                        setConfirmId(null);
                        if (replyTo && (replyTo.commentId === comment.id || replyTo.rootId === comment.id)) {
                          cancelReply();
                        }
                        onToast(isReply ? 'Resposta excluída' : 'Comentário excluído');
                      }}
                    >
                      Sim
                    </button>
                    <button
                      type="button"
                      className="sa-feed-comment__action"
                      onClick={() => setConfirmId(null)}
                    >
                      Não
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="sa-feed-comment__action"
                    onClick={() => setConfirmId(comment.id)}
                  >
                    Excluir
                  </button>
                ))}
            </div>
          </div>
        </div>
      );
    };

    return (
      <div className="sa-feed-comments">
        {hiddenRoots > 0 && (
          <button type="button" className="sa-feed-comments__more" onClick={onExpand}>
            Ver {hiddenRoots === 1 ? 'mais 1 comentário' : `mais ${hiddenRoots} comentários`}
          </button>
        )}

        {visibleRoots.length > 0 && (
          <ul className="sa-feed-comments__list">
            {visibleRoots.map((root) => {
              const replies = repliesOf(root.id);
              const threadOpen = openThreads.has(root.id);
              const shownReplies = threadOpen ? replies : replies.slice(-COLLAPSED_REPLIES);
              const hiddenReplies = replies.length - shownReplies.length;
              const replying = replyTo?.rootId === root.id && currentUser;

              return (
                <li key={root.id} className="sa-feed-thread">
                  {renderComment(root, false)}

                  {(replies.length > 0 || replying) && (
                    <div className="sa-feed-thread__replies">
                      {hiddenReplies > 0 && (
                        <button
                          type="button"
                          className="sa-feed-thread__more"
                          onClick={() => openThread(root.id)}
                        >
                          <CornerDownRight aria-hidden />
                          Ver {hiddenReplies === 1 ? '1 resposta anterior' : `${hiddenReplies} respostas anteriores`}
                        </button>
                      )}
                      {shownReplies.length > 0 && (
                        <ul className="sa-feed-thread__list">
                          {shownReplies.map((reply) => (
                            <li key={reply.id}>{renderComment(reply, true)}</li>
                          ))}
                        </ul>
                      )}
                      {replying && (
                        <div className="sa-feed-thread__reply">
                          <p className="sa-feed-thread__reply-label">
                            Respondendo a <strong>{replyTo.nickname}</strong>
                            <button
                              type="button"
                              className="sa-feed-thread__reply-cancel"
                              onClick={cancelReply}
                              aria-label="Cancelar resposta"
                            >
                              <X aria-hidden />
                            </button>
                          </p>
                          <CommentInput
                            ref={replyInputRef}
                            id={`reply-${root.id}`}
                            avatar={currentUser.avatar}
                            value={replyDraft}
                            onChange={setReplyDraft}
                            onSubmit={submitReply}
                            onCancel={cancelReply}
                            placeholder={`Responder a ${replyTo.nickname}...`}
                            compact
                          />
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {currentUser ? (
          <CommentInput
            ref={inputRef}
            id={`comment-${post.id}`}
            avatar={currentUser.avatar}
            value={draft}
            onChange={setDraft}
            onSubmit={submitComment}
            placeholder="Escreva um comentário..."
          />
        ) : (
          <p className="sa-feed-comments__guest">
            <Link to="/login">Entre</Link> para comentar, responder e curtir.
          </p>
        )}
      </div>
    );
  }
);

FeedComments.displayName = 'FeedComments';
