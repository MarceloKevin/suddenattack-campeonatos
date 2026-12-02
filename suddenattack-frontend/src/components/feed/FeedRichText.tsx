import React from 'react';

const TOKEN = /(https?:\/\/[^\s<>"']+|#(?=[\p{N}_]*\p{L})[\p{L}\p{N}_]+|@[\p{L}\p{N}_]+)/gu;
const TRAILING_PUNCTUATION = /[),.!?;:'"]+$/;

const shortUrl = (url: string) => {
  const display = url.replace(/^https?:\/\/(www\.)?/, '');
  return display.length > 48 ? `${display.slice(0, 45)}…` : display;
};

/** Texto com quebras de linha preservadas, links clicáveis e #hashtags / @menções destacadas */
export const FeedRichText: React.FC<{ text: string; className?: string }> = ({ text, className }) => (
  <p className={className}>
    {text.split(TOKEN).map((part, index) => {
      if (/^https?:\/\//.test(part)) {
        const trailing = part.match(TRAILING_PUNCTUATION)?.[0] ?? '';
        const url = trailing ? part.slice(0, -trailing.length) : part;
        return (
          <React.Fragment key={index}>
            <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="sa-feed-url">
              {shortUrl(url)}
            </a>
            {trailing}
          </React.Fragment>
        );
      }
      if (part.startsWith('#') && part.length > 1) {
        return (
          <span key={index} className="sa-feed-hashtag">
            {part}
          </span>
        );
      }
      if (part.startsWith('@') && part.length > 1) {
        return (
          <span key={index} className="sa-feed-mention">
            {part}
          </span>
        );
      }
      return <React.Fragment key={index}>{part}</React.Fragment>;
    })}
  </p>
);
