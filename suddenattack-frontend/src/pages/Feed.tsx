import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  Clock,
  Flame,
  Heart,
  Image as ImageIcon,
  LayoutList,
  LogIn,
  MessageCircle,
  MonitorPlay,
  Newspaper,
  ScrollText,
  Trophy,
  UserRound,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useFeed } from '../context/FeedContext';
import { FeedComposer } from '../components/feed/FeedComposer';
import { FeedPostCard } from '../components/feed/FeedPostCard';
import { ReportPlayerModal } from '../components/profile/ReportPlayerModal';
import { FeedPost, IN_GAME_ROLE_LABELS, User } from '../types';
import { paths } from '../utils/paths';
import { cn } from '../utils/cn';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import rankingBg from '../assets/ranking-bg.png';
import '../components/feed/Feed.css';

type FeedFilter = 'all' | 'images' | 'videos' | 'polls' | 'mine';
type FeedSort = 'recent' | 'top';
type Toast = { id: number; text: string; ok: boolean } | null;

const PAGE_SIZE = 5;
const TRENDING_WINDOW_MS = 7 * 24 * 3_600_000;

const FILTERS: { value: FeedFilter; label: string; icon: React.ElementType; requiresLogin?: boolean }[] = [
  { value: 'all', label: 'Tudo', icon: LayoutList },
  { value: 'images', label: 'Imagens', icon: ImageIcon },
  { value: 'videos', label: 'Vídeos e lives', icon: MonitorPlay },
  { value: 'polls', label: 'Enquetes', icon: BarChart3 },
  { value: 'mine', label: 'Meus posts', icon: UserRound, requiresLogin: true },
];

const engagement = (post: FeedPost) => post.likedBy.length + post.comments.length * 2;

const snippet = (post: FeedPost) => {
  if (post.text) return post.text.length > 70 ? `${post.text.slice(0, 70).trimEnd()}…` : post.text;
  if (post.link) return post.link.title;
  if (post.images.length > 0) return `${post.images.length} ${post.images.length === 1 ? 'imagem' : 'imagens'}`;
  return 'Post';
};

const isVideoPost = (post: FeedPost) => Boolean(post.link && post.link.provider !== 'web');

const matchesFilter = (post: FeedPost, filter: FeedFilter, userId?: string) => {
  if (filter === 'images') return post.images.length > 0;
  if (filter === 'videos') return isVideoPost(post);
  if (filter === 'polls') return Boolean(post.poll);
  if (filter === 'mine') return post.authorId === userId;
  return true;
};

export const FeedPage: React.FC = () => {
  const { currentUser, users, teams, tournaments } = useAuth();
  const { posts } = useFeed();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filter, setFilter] = useState<FeedFilter>('all');
  const [sort, setSort] = useState<FeedSort>('recent');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [reportUser, setReportUser] = useState<User | null>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const pendingScrollId = useRef<string | null>(null);

  useDocumentTitle('Feed da comunidade');

  const showToast = useCallback((text: string, ok = true) => {
    setToast({ id: Date.now(), text, ok });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (filter === 'mine' && !currentUser) setFilter('all');
  }, [filter, currentUser]);

  const filtered = useMemo(() => {
    const list = posts.filter((post) => matchesFilter(post, filter, currentUser?.id));
    const byDate = (a: FeedPost, b: FeedPost) =>
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    return [...list].sort(sort === 'top' ? (a, b) => engagement(b) - engagement(a) || byDate(a, b) : byDate);
  }, [posts, filter, sort, currentUser?.id]);

  const visiblePosts = filtered.slice(0, visibleCount);
  const hasMore = visibleCount < filtered.length;

  const changeFilter = (value: FeedFilter) => {
    setFilter(value);
    setVisibleCount(PAGE_SIZE);
  };

  const changeSort = (value: FeedSort) => {
    setSort(value);
    setVisibleCount(PAGE_SIZE);
  };

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) setVisibleCount((count) => count + PAGE_SIZE);
      },
      { rootMargin: '400px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, visiblePosts.length]);

  /** Resolvido em efeito para enxergar posts recém-publicados na lista atualizada */
  const [focusRequest, setFocusRequest] = useState<string | null>(null);
  const focusPost = useCallback((postId: string) => setFocusRequest(postId), []);

  useEffect(() => {
    if (!focusRequest) return;
    setFocusRequest(null);
    const ordered = [...posts].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    const index = ordered.findIndex((p) => p.id === focusRequest);
    if (index === -1) {
      showToast('Este post não está mais disponível', false);
      return;
    }
    setFilter('all');
    setSort('recent');
    pendingScrollId.current = focusRequest;
    setVisibleCount((count) => Math.max(count, PAGE_SIZE, index + 1));
    setHighlightId(focusRequest);
  }, [focusRequest, posts, showToast]);

  const linkedPostId = searchParams.get('post');
  useEffect(() => {
    if (linkedPostId) focusPost(linkedPostId);
  }, [linkedPostId, focusPost]);

  useEffect(() => {
    const id = pendingScrollId.current;
    if (!id) return;
    const el = document.getElementById(`post-${id}`);
    if (!el) return;
    pendingScrollId.current = null;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  useEffect(() => {
    if (!highlightId) return;
    const timer = window.setTimeout(() => setHighlightId(null), 2600);
    return () => window.clearTimeout(timer);
  }, [highlightId]);

  const openTrending = (postId: string) => {
    setSearchParams({ post: postId }, { replace: true });
    focusPost(postId);
  };

  const myStats = useMemo(() => {
    if (!currentUser) return null;
    const mine = posts.filter((p) => p.authorId === currentUser.id);
    return {
      posts: mine.length,
      likes: mine.reduce((sum, p) => sum + p.likedBy.length, 0),
      comments: mine.reduce((sum, p) => sum + p.comments.length, 0),
    };
  }, [posts, currentUser]);

  const trending = useMemo(() => {
    const since = Date.now() - TRENDING_WINDOW_MS;
    return posts
      .filter((p) => new Date(p.createdAt).getTime() >= since && engagement(p) > 0)
      .sort((a, b) => engagement(b) - engagement(a))
      .slice(0, 3);
  }, [posts]);

  const upcoming = tournaments.filter((t) => t.status === 'open').slice(0, 3);
  const myTeam = currentUser?.teamId ? teams.find((t) => t.id === currentUser.teamId) : undefined;
  const countFor = (value: FeedFilter) =>
    posts.filter((p) => matchesFilter(p, value, currentUser?.id)).length;

  const availableFilters = FILTERS.filter((f) => !f.requiresLogin || currentUser);

  return (
    <div className="sa-feed">
      <div className="sa-feed__bg" aria-hidden>
        <div className="sa-feed__bg-image" style={{ backgroundImage: `url(${rankingBg})` }} />
        <div className="sa-feed__bg-overlay" />
        <div className="sa-feed__bg-grid" />
      </div>

      <div className="sa-feed__inner">
        <h1 className="sr-only">Feed da comunidade</h1>

        <div className="sa-feed-layout">
          {/* ── Coluna esquerda ── */}
          <aside className="sa-feed-aside sa-feed-aside--left">
            {currentUser ? (
              <div className="sa-feed-card sa-feed-me">
                <div className="sa-feed-me__banner" style={{ backgroundImage: `url(${currentUser.banner || rankingBg})` }} />
                <Link to={paths.player(currentUser.id)} className="sa-feed-me__avatar">
                  <img src={currentUser.avatar} alt={currentUser.nickname} />
                </Link>
                <Link to={paths.player(currentUser.id)} className="sa-feed-me__nick font-display">
                  {currentUser.nickname}
                </Link>
                <p className="sa-feed-me__sub">
                  {myTeam ? (
                    <Link to={paths.team(myTeam.id)}>{myTeam.name}</Link>
                  ) : (
                    'Sem time'
                  )}
                  {currentUser.inGameRole && <> · {IN_GAME_ROLE_LABELS[currentUser.inGameRole]}</>}
                </p>
                {myStats && (
                  <dl className="sa-feed-me__stats">
                    <div>
                      <dt>Posts</dt>
                      <dd>{myStats.posts}</dd>
                    </div>
                    <div>
                      <dt>Curtidas</dt>
                      <dd>{myStats.likes}</dd>
                    </div>
                    <div>
                      <dt>Coment.</dt>
                      <dd>{myStats.comments}</dd>
                    </div>
                  </dl>
                )}
              </div>
            ) : (
              <div className="sa-feed-card sa-feed-guest">
                <LogIn aria-hidden />
                <p className="font-display">Faça parte da comunidade</p>
                <span>Entre para publicar, curtir, comentar e votar nas enquetes.</span>
                <Link to="/login" className="sa-feed-btn sa-feed-btn--primary">
                  Entrar
                </Link>
              </div>
            )}

            <nav className="sa-feed-card sa-feed-nav" aria-label="Filtrar posts">
              {availableFilters.map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  className={cn('sa-feed-nav__item', filter === value && 'is-active')}
                  aria-pressed={filter === value}
                  onClick={() => changeFilter(value)}
                >
                  <Icon aria-hidden />
                  <span>{label}</span>
                  <span className="sa-feed-nav__count">{countFor(value)}</span>
                </button>
              ))}
            </nav>
          </aside>

          {/* ── Coluna central ── */}
          <main className="sa-feed-main" aria-label="Posts da comunidade">
            {currentUser ? (
              <FeedComposer
                user={currentUser}
                onPublished={(postId) => {
                  showToast('Post publicado!');
                  setSearchParams({}, { replace: true });
                  focusPost(postId);
                }}
              />
            ) : (
              <div className="sa-feed-card sa-feed-guest-bar">
                <span>
                  <LogIn aria-hidden />
                  Entre na sua conta para publicar no feed.
                </span>
                <Link to="/login" className="sa-feed-btn sa-feed-btn--primary">
                  Entrar
                </Link>
              </div>
            )}

            <div className="sa-feed-toolbar">
              <div className="sa-feed-toolbar__filters" role="group" aria-label="Filtrar posts">
                {availableFilters.map(({ value, label, icon: Icon }) => (
                  <button
                    key={value}
                    type="button"
                    className={cn('sa-feed-pill', filter === value && 'is-active')}
                    aria-pressed={filter === value}
                    onClick={() => changeFilter(value)}
                  >
                    <Icon aria-hidden />
                    {label}
                  </button>
                ))}
              </div>
              <div className="sa-feed-segment" role="radiogroup" aria-label="Ordenar posts">
                <button
                  type="button"
                  role="radio"
                  aria-checked={sort === 'recent'}
                  className="sa-feed-segment__btn"
                  onClick={() => changeSort('recent')}
                >
                  <Clock aria-hidden />
                  Recentes
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={sort === 'top'}
                  className="sa-feed-segment__btn"
                  onClick={() => changeSort('top')}
                >
                  <Flame aria-hidden />
                  Em alta
                </button>
              </div>
            </div>

            {visiblePosts.length === 0 ? (
              <div className="sa-feed-card sa-feed-empty">
                <Newspaper aria-hidden />
                <p className="font-display">
                  {filter === 'mine' ? 'Você ainda não publicou nada' : 'Nenhum post por aqui'}
                </p>
                <span>
                  {filter === 'mine'
                    ? 'Que tal compartilhar sua última jogada com a comunidade?'
                    : 'Tente outro filtro ou seja o primeiro a publicar.'}
                </span>
                {filter !== 'all' && (
                  <button type="button" className="sa-feed-btn sa-feed-btn--ghost" onClick={() => changeFilter('all')}>
                    Ver todos os posts
                  </button>
                )}
              </div>
            ) : (
              <div className="sa-feed-list">
                {visiblePosts.map((post) => (
                  <FeedPostCard
                    key={post.id}
                    post={post}
                    highlighted={highlightId === post.id}
                    onToast={showToast}
                    onReport={setReportUser}
                  />
                ))}
              </div>
            )}

            {hasMore ? (
              <div ref={sentinelRef} className="sa-feed-loading" aria-live="polite">
                <span className="sa-feed-skeleton" aria-hidden />
                Carregando mais posts...
              </div>
            ) : (
              visiblePosts.length > 0 && (
                <p className="sa-feed-end">
                  <CheckCircle2 aria-hidden />
                  Você está em dia com o feed
                </p>
              )
            )}
          </main>

          {/* ── Coluna direita ── */}
          <aside className="sa-feed-aside sa-feed-aside--right">
            <section className="sa-feed-card sa-feed-widget" aria-labelledby="feed-trending-title">
              <h2 className="sa-feed-widget__title font-display" id="feed-trending-title">
                <Flame aria-hidden />
                Em alta
              </h2>
              {trending.length === 0 ? (
                <p className="sa-feed-muted">Nenhum post em alta nos últimos 7 dias.</p>
              ) : (
                <ol className="sa-feed-trending">
                  {trending.map((post, index) => {
                    const author = users.find((u) => u.id === post.authorId);
                    return (
                      <li key={post.id}>
                        <button type="button" className="sa-feed-trending__item" onClick={() => openTrending(post.id)}>
                          <span className="sa-feed-trending__rank">{index + 1}</span>
                          <span className="sa-feed-trending__body">
                            <span className="sa-feed-trending__author">{author?.nickname ?? 'Jogador'}</span>
                            <span className="sa-feed-trending__text">
                              {post.poll && <BarChart3 aria-label="Enquete" />}
                              {!post.poll && isVideoPost(post) && <MonitorPlay aria-label="Com vídeo" />}
                              {!post.poll && !isVideoPost(post) && post.images.length > 0 && (
                                <ImageIcon aria-label="Com imagens" />
                              )}
                              {snippet(post)}
                            </span>
                            <span className="sa-feed-trending__stats">
                              <Heart aria-hidden /> {post.likedBy.length}
                              <MessageCircle aria-hidden /> {post.comments.length}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>

            <section className="sa-feed-card sa-feed-widget" aria-labelledby="feed-tours-title">
              <h2 className="sa-feed-widget__title font-display" id="feed-tours-title">
                <Trophy aria-hidden />
                Inscrições abertas
              </h2>
              {upcoming.length === 0 ? (
                <p className="sa-feed-muted">Nenhum torneio com inscrições abertas.</p>
              ) : (
                <ul className="sa-feed-tours">
                  {upcoming.map((t) => (
                    <li key={t.id}>
                      <Link to={paths.tournament(t.id)} className="sa-feed-tours__item">
                        <span className="sa-feed-tours__icon">
                          <Trophy aria-hidden />
                        </span>
                        <span className="min-w-0">
                          <span className="sa-feed-tours__name">{t.name}</span>
                          <span className="sa-feed-tours__date">
                            <CalendarDays aria-hidden />
                            {t.startDate}
                            {t.prizePool && <> · {t.prizePool}</>}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <Link to="/torneios" className="sa-feed-widget__more">
                Ver todos os torneios
              </Link>
            </section>

            <section className="sa-feed-card sa-feed-widget" aria-labelledby="feed-rules-title">
              <h2 className="sa-feed-widget__title font-display" id="feed-rules-title">
                <ScrollText aria-hidden />
                Regras da comunidade
              </h2>
              <ul className="sa-feed-rules">
                <li>Respeite todos os jogadores — sem ofensas ou discriminação.</li>
                <li>Nada de divulgação de cheats, contas ou golpes.</li>
                <li>Use o menu ⋯ do post para denunciar conteúdo indevido.</li>
              </ul>
            </section>
          </aside>
        </div>
      </div>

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

      {reportUser && (
        <ReportPlayerModal isOpen player={reportUser} onClose={() => setReportUser(null)} />
      )}
    </div>
  );
};
