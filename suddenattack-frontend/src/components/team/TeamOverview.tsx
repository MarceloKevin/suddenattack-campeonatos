import React from 'react';
import { Team } from '../../types';
import { SOCIAL_NETWORKS, buildSocialUrl } from '../../utils/socialNetworks';
import { cardClass, SectionLabel, SectionTitle } from './shared';

interface TeamOverviewProps {
  team: Team;
}

export const TeamOverview: React.FC<TeamOverviewProps> = ({ team }) => {
  const socials = SOCIAL_NETWORKS.map((network) => ({
    network,
    href: buildSocialUrl(network.key, team.socialLinks?.[network.key] || ''),
  })).filter((item) => item.href);

  return (
    <section className={`${cardClass} p-5 sm:p-6 space-y-5`}>
      <div>
        <SectionLabel>Identidade</SectionLabel>
        <SectionTitle className="mt-1">Sobre o time</SectionTitle>
        <p className="mt-3 text-sm text-[#B8BEC9] leading-relaxed">{team.description}</p>
      </div>

      {socials.length > 0 && (
        <ul className="flex flex-wrap gap-2.5" aria-label={`Redes sociais de ${team.name}`}>
          {socials.map(({ network, href }) => (
            <li key={network.key}>
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={network.label}
                title={network.label}
                className="group flex items-center justify-center w-11 h-11 rounded-xl border border-[#1D2633] bg-[#0B0F15] hover:border-[#E31B23]/50 hover:bg-[#10151D] transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E31B23]/50"
              >
                <span className="transition-transform duration-200 group-hover:scale-110">
                  {network.icon}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
