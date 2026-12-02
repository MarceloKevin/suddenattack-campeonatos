import React from 'react';
import { BarChart3, CheckCircle2, Trophy } from 'lucide-react';
import { FeedPoll as FeedPollType } from '../../types';
import { formatTimeLeft } from '../../utils/relativeTime';
import { cn } from '../../utils/cn';

interface FeedPollProps {
  poll: FeedPollType;
  currentUserId?: string;
  onVote: (optionId: string) => void;
}

export const FeedPoll: React.FC<FeedPollProps> = ({ poll, currentUserId, onVote }) => {
  const total = poll.options.reduce((sum, o) => sum + o.voterIds.length, 0);
  const myVote = currentUserId
    ? poll.options.find((o) => o.voterIds.includes(currentUserId))
    : undefined;
  const closed = new Date(poll.endsAt).getTime() <= Date.now();
  const showResults = Boolean(myVote) || closed || !currentUserId;
  const topVotes = Math.max(...poll.options.map((o) => o.voterIds.length));

  return (
    <div className="sa-feed-poll">
      <ul className="sa-feed-poll__options">
        {poll.options.map((option) => {
          const votes = option.voterIds.length;
          const pct = total > 0 ? Math.round((votes / total) * 100) : 0;
          const isMine = myVote?.id === option.id;
          const isWinner = closed && votes > 0 && votes === topVotes;

          if (!showResults) {
            return (
              <li key={option.id}>
                <button
                  type="button"
                  className="sa-feed-poll__option"
                  onClick={() => onVote(option.id)}
                >
                  <span className="sa-feed-poll__radio" aria-hidden />
                  {option.text}
                </button>
              </li>
            );
          }

          return (
            <li
              key={option.id}
              className={cn('sa-feed-poll__result', isMine && 'is-mine', isWinner && 'is-winner')}
            >
              <span className="sa-feed-poll__bar" style={{ width: `${pct}%` }} aria-hidden />
              <span className="sa-feed-poll__label">
                {option.text}
                {isMine && <CheckCircle2 aria-label="Seu voto" />}
                {isWinner && <Trophy aria-label="Mais votada" />}
              </span>
              <span className="sa-feed-poll__pct">{pct}%</span>
            </li>
          );
        })}
      </ul>

      <p className="sa-feed-poll__meta">
        <BarChart3 aria-hidden />
        <span>
          {total} {total === 1 ? 'voto' : 'votos'}
        </span>
        <span aria-hidden>·</span>
        <span className={cn(closed && 'is-closed')}>{formatTimeLeft(poll.endsAt)}</span>
        {!currentUserId && !closed && (
          <>
            <span aria-hidden>·</span>
            <span>Entre para votar</span>
          </>
        )}
      </p>
    </div>
  );
};
