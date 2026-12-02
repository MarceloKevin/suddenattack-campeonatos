import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, ChevronDown, Newspaper, PenSquare } from 'lucide-react';
import { User } from '../../types';
import { useFeed } from '../../context/FeedContext';
import { FeedPostCard } from '../feed/FeedPostCard';
import { ReportPlayerModal } from './ReportPlayerModal';
import { cardClass } from './shared';
import { cn } from '../../utils/cn';
import '../feed/Feed.css';

const PAGE_SIZE = 3;

interface ProfilePostsProps {
  user: User;
  isOwnProfile: boolean;
}

type Toast = { id: number; text: string; ok: boolean } | null;

export const ProfilePosts: React.FC<ProfilePostsProps> = ({ user, isOwnProfile }) => {
  const { posts } = useFeed();
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [toast, setToast] = useState<Toast>(null);
  const [reportUser, setReportUser] = useState<User | null>(null);

  const userPosts = useMemo(
    () =>
      posts
        .filter((p) => p.authorId === user.id)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [posts, user.id]
  );

  useEffect(() => setVisible(PAGE_SIZE), [user.id]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const showToast = useCallback((text: string, ok = true) => {
    setToast({ id: Date.now(), text, ok });
  }, []);

  const shown = userPosts.slice(0, visible);
  const remaining = userPosts.length - shown.length;

  return (
    <section className={`${cardClass} p-5 sm:p-6`} aria-labelledby="profile-posts-title">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div>
          <h2
            id="profile-posts-title"
            className="text-sm font-bold uppercase tracking-wide text-white flex items-center gap-2"
          >
            <Newspaper className="w-4 h-4 text-[#E31B23]" aria-hidden />
            Publicações
            <span className="px-2 py-0.5 rounded-full bg-white/5 border border-[#1D2633] text-[10px] font-mono text-[#8B93A7]">
              {userPosts.length}
            </span>
          </h2>
          <p className="text-[11px] text-[#8B93A7] mt-1">
            {isOwnProfile ? 'Suas publicações no feed da comunidade.' : `Publicações de ${user.nickname} no feed da comunidade.`}
          </p>
        </div>
        <Link
          to="/feed"
          className="text-[10px] font-mono uppercase tracking-wider text-[#E31B23] hover:text-[#ff4d55] inline-flex items-center gap-1 shrink-0 transition-colors"
        >
          Ir para o feed <ArrowRight className="w-3 h-3" />
        </Link>
      </div>

      <div className="sa-feed-scope max-w-[680px] mx-auto">
        {userPosts.length === 0 ? (
          <div className="sa-feed-card sa-feed-empty">
            <Newspaper aria-hidden />
            <p className="font-display">
              {isOwnProfile ? 'Você ainda não publicou nada' : 'Nenhuma publicação ainda'}
            </p>
            <span>
              {isOwnProfile
                ? 'Compartilhe jogadas, vídeos e enquetes com a comunidade.'
                : `${user.nickname} ainda não publicou nada no feed.`}
            </span>
            {isOwnProfile && (
              <Link to="/feed" className="sa-feed-btn sa-feed-btn--primary">
                <PenSquare aria-hidden />
                Criar publicação
              </Link>
            )}
          </div>
        ) : (
          <div className="sa-feed-list">
            {shown.map((post) => (
              <FeedPostCard key={post.id} post={post} onToast={showToast} onReport={setReportUser} />
            ))}
          </div>
        )}

        {remaining > 0 && (
          <div className="flex justify-center mt-4">
            <button
              type="button"
              className="sa-feed-btn sa-feed-btn--ghost"
              onClick={() => setVisible((v) => v + PAGE_SIZE)}
            >
              <ChevronDown aria-hidden />
              Ver mais publicações ({remaining})
            </button>
          </div>
        )}

        {toast && (
          <div
            key={toast.id}
            className={cn('sa-feed-toast', !toast.ok && 'is-error')}
            role={toast.ok ? 'status' : 'alert'}
          >
            {toast.ok ? <CheckCircle2 aria-hidden /> : <AlertTriangle aria-hidden />}
            {toast.text}
          </div>
        )}
      </div>

      {reportUser && (
        <ReportPlayerModal isOpen player={reportUser} onClose={() => setReportUser(null)} />
      )}
    </section>
  );
};
