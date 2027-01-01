// =============================================================================
// Module Selector Modal — Search / Filter / Favorites / Datasheet
// =============================================================================

import { useMemo, useState, useEffect } from 'react';
import { X, Search, ExternalLink, Star } from 'lucide-react';
import { MODULE_DATABASE, matchesProjectType } from '../store/designStore';
import type { ModuleSpec } from '../store/types';

const FAVORITES_KEY = 'solar-studio.favorite-modules';

function loadFavorites(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

interface Props {
  currentId: string;
  onSelect: (moduleId: string) => void;
  onClose: () => void;
  /** Restrict the list to a project category (residential/commercial/utility). */
  category?: 'residential' | 'commercial' | 'utility';
}

export default function ModuleSelectorModal({ currentId, onSelect, onClose, category }: Props) {
  const [query, setQuery] = useState('');
  const [minW, setMinW] = useState<string>('');
  const [maxW, setMaxW] = useState<string>('');
  const [favorites, setFavorites] = useState<string[]>(loadFavorites);

  useEffect(() => {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
  }, [favorites]);

  const toggleFavorite = (id: string) => {
    setFavorites(prev => (prev.includes(id) ? prev.filter(f => f !== id) : [...prev, id]));
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const min = minW ? Number(minW) : -Infinity;
    const max = maxW ? Number(maxW) : Infinity;
    return MODULE_DATABASE.filter(m => {
      if (category && !matchesProjectType(m, category)) return false;
      if (m.wattage < min || m.wattage > max) return false;
      if (!q) return true;
      return (
        m.brand.toLowerCase().includes(q) ||
        m.model.toLowerCase().includes(q) ||
        `${m.wattage}`.includes(q) ||
        (m.cellType?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [query, minW, maxW, category]);

  const favoriteModules = useMemo(
    () => filtered.filter(m => favorites.includes(m.id)),
    [filtered, favorites]
  );
  const otherModules = useMemo(
    () => filtered.filter(m => !favorites.includes(m.id)),
    [filtered, favorites]
  );

  const handlePick = (id: string) => {
    onSelect(id);
    onClose();
  };

  const renderRow = (m: ModuleSpec) => (
    <div
      key={m.id}
      className={`module-row ${m.id === currentId ? 'module-row-active' : ''}`}
      onClick={() => handlePick(m.id)}
    >
      <button
        className={`module-fav-btn ${favorites.includes(m.id) ? 'active' : ''}`}
        title={favorites.includes(m.id) ? 'Remove from favorites' : 'Add to favorites'}
        onClick={e => { e.stopPropagation(); toggleFavorite(m.id); }}
      >
        <Star size={13} fill={favorites.includes(m.id) ? '#fbbf24' : 'none'} />
      </button>
      <div className="module-row-make">{m.brand}</div>
      <div className="module-row-model">{m.model}</div>
      <div className="module-row-watt">{m.wattage} W</div>
      {m.datasheetUrl ? (
        <a
          className="module-row-datasheet"
          href={m.datasheetUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={e => e.stopPropagation()}
        >
          Datasheet <ExternalLink size={11} />
        </a>
      ) : (
        <span className="module-row-datasheet module-row-datasheet-empty">—</span>
      )}
    </div>
  );

  return (
    <div className="studio-modal-overlay" onClick={onClose}>
      <div className="module-selector-modal" onClick={e => e.stopPropagation()}>
        <div className="module-selector-header">
          <h3>Select Module</h3>
          <button className="module-close-btn" onClick={onClose}><X size={18} /></button>
        </div>

        <div className="module-selector-filters">
          <div className="module-filter-group module-filter-search">
            <label>Make / Model</label>
            <div className="module-search-input">
              <Search size={14} />
              <input
                autoFocus
                type="text"
                placeholder="Search Module"
                value={query}
                onChange={e => setQuery(e.target.value)}
              />
            </div>
          </div>
          <div className="module-filter-group">
            <label>Size</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                type="number"
                className="module-watt-input"
                placeholder="Min(W)"
                value={minW}
                onChange={e => setMinW(e.target.value)}
              />
              <input
                type="number"
                className="module-watt-input"
                placeholder="Max(W)"
                value={maxW}
                onChange={e => setMaxW(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="module-selector-list">
          {favoriteModules.length > 0 && (
            <>
              <div className="module-list-section-title">Favorites</div>
              {favoriteModules.map(renderRow)}
            </>
          )}

          {otherModules.length > 0 && (
            <>
              {favoriteModules.length > 0 && (
                <div className="module-list-section-title">All Modules</div>
              )}
              {otherModules.map(renderRow)}
            </>
          )}

          {filtered.length === 0 && (
            <div className="module-list-empty">No modules match your filters.</div>
          )}
        </div>
      </div>
    </div>
  );
}
