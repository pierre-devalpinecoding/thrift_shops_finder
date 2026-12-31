import { Heart, List, Map as MapIcon, Settings } from 'lucide-react';
import type { AppTab } from './TopBar';

interface BottomNavigationProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  favoritesCount: number;
}

const ITEMS: { id: AppTab; label: string }[] = [
  { id: 'map', label: 'Carte' },
  { id: 'list', label: 'Liste' },
  { id: 'favorites', label: 'Favoris' },
  { id: 'settings', label: 'Réglages' },
];

export function BottomNavigation({ activeTab, onSelectTab, favoritesCount }: BottomNavigationProps) {
  return (
    <nav className="bottom-nav" aria-label="Navigation mobile">
      {ITEMS.map((item) => {
        const isActive = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            className={`bottom-nav__item ${isActive ? 'bottom-nav__item--active' : ''}`}
            aria-current={isActive ? 'page' : undefined}
            onClick={() => onSelectTab(item.id)}
          >
            {item.id === 'map' && <MapIcon size={19} strokeWidth={1.8} aria-hidden="true" />}
            {item.id === 'list' && <List size={19} strokeWidth={1.8} aria-hidden="true" />}
            {item.id === 'favorites' && (
              <Heart
                size={19}
                strokeWidth={1.8}
                fill={isActive ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
            )}
            {item.id === 'settings' && <Settings size={19} strokeWidth={1.8} aria-hidden="true" />}
            <span>
              {item.label}
              {item.id === 'favorites' && favoritesCount > 0 ? ` (${favoritesCount})` : ''}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
