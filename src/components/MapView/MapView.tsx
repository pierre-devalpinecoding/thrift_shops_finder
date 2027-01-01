import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import './MapView.css';
import maplibreGL from '@maplibre/maplibre-gl-leaflet';
import L from 'leaflet';
import 'leaflet.markercluster';
import { setWorkerUrl } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { ArrowLeft, Crosshair, List, RotateCcw, Search, X } from 'lucide-react';

setWorkerUrl(maplibreWorkerUrl);
import { useCallback, useEffect, useRef, useState } from 'react';
import { Circle, MapContainer, Marker, TileLayer, useMap } from 'react-leaflet';
import type { GeoPosition, GeolocationStatus } from '../../hooks/useGeolocation';
import type { RegionConfig, RegionId } from '../../types/region';
import { CATEGORY_MAP, type ProductCategory } from '../../types/shop';
import { calculateDistanceMeters } from '../../utils/distance';
import type { MapBounds, ShopWithMeta } from '../../utils/filterShops';
import { formatShopName } from '../../utils/formatDisplay';
import { getCategoryMarkerSvg } from '../CategoryIcon';
import { buildTrouveMapStyle, getMapGlyphsUrl, type MapTheme } from './mapStyles';

const AUTO_FLY_USER_MAX_DISTANCE_METERS = 100_000;
const NEIGHBOURHOOD_RETURN_MIN_ZOOM = 15;
const MOBILE_SHEET_CLEARANCE_PX = 192;
const VECTOR_ATTRIBUTION =
  '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · <a href="https://openfreemap.org">OpenFreeMap</a>';

function isWebGLSupported(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

function resolveDocumentTheme(): MapTheme {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return 'light';
  }
  const datasetTheme = document.documentElement.dataset.theme;
  if (datasetTheme === 'dark' || datasetTheme === 'light') {
    return datasetTheme;
  }
  const metaContent = document
    .querySelector<HTMLMetaElement>('meta[name="color-scheme"]')
    ?.getAttribute('content')
    ?.trim();
  if (metaContent === 'dark' || metaContent === 'light') {
    return metaContent;
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function useResolvedTheme(): MapTheme {
  const [theme, setTheme] = useState<MapTheme>(() => resolveDocumentTheme());

  useEffect(() => {
    const syncTheme = () => {
      setTheme(resolveDocumentTheme());
    };

    syncTheme();

    const rootObserver = new MutationObserver(syncTheme);
    rootObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });

    const headObserver = new MutationObserver(syncTheme);
    if (document.head) {
      headObserver.observe(document.head, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['content', 'name'],
      });
    }

    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    media?.addEventListener('change', syncTheme);

    return () => {
      rootObserver.disconnect();
      headObserver.disconnect();
      media?.removeEventListener('change', syncTheme);
    };
  }, []);

  return theme;
}

function VectorBaseLayer({ webglSupported }: { webglSupported: boolean }) {
  const map = useMap();
  const theme = useResolvedTheme();
  const layerRef = useRef<L.MaplibreGL | null>(null);
  const themeRef = useRef<MapTheme>(theme);
  const mountedThemeRef = useRef<MapTheme>(theme);
  themeRef.current = theme;

  useEffect(() => {
    if (!webglSupported) return;

    const initialTheme = themeRef.current;
    mountedThemeRef.current = initialTheme;
    const layer = maplibreGL({
      style: buildTrouveMapStyle(initialTheme, getMapGlyphsUrl()),
      interactive: false,
      attributionControl: false,
    });

    layerRef.current = layer;
    map.addLayer(layer);
    map.attributionControl?.addAttribution(VECTOR_ATTRIBUTION);

    return () => {
      map.attributionControl?.removeAttribution(VECTOR_ATTRIBUTION);
      map.removeLayer(layer);
      layerRef.current = null;
    };
  }, [map, webglSupported]);

  useEffect(() => {
    if (!webglSupported) return;
    if (mountedThemeRef.current === theme) return;
    mountedThemeRef.current = theme;
    const glMap = layerRef.current?.getMaplibreMap();
    if (!glMap) return;
    glMap.setStyle(buildTrouveMapStyle(theme, getMapGlyphsUrl()));
  }, [theme, webglSupported]);

  if (!webglSupported) {
    return (
      <TileLayer
        url="https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png"
        maxZoom={20}
        attribution='données © <a href="https://osm.org/copyright">OpenStreetMap</a>/ODbL - rendu <a href="https://openstreetmap.fr">OSM France</a>'
      />
    );
  }

  return null;
}

function getRegionReturnLabel(regionId: RegionId): string {
  switch (regionId) {
    case 'geneva':
      return 'Tout Genève';
    case 'lausanne':
      return 'Tout Lausanne';
    case 'idf':
    default:
      return 'Tout Paris';
  }
}

function createShopDivIcon(category: ProductCategory, isSelected: boolean): L.DivIcon {
  const color = CATEGORY_MAP[category]?.color ?? CATEGORY_MAP.general.color;
  const svg = getCategoryMarkerSvg(category, isSelected ? 18 : 12);
  const selectedClass = isSelected ? 'trouve-marker--selected' : '';

  return L.divIcon({
    className: 'trouve-marker-wrapper',
    iconSize: [44, 44],
    iconAnchor: [22, 22],
    html: `<div class="trouve-marker ${selectedClass}" style="--marker-color:${color}">${svg}</div>`,
  });
}

function createClusterDivIcon(cluster: L.MarkerCluster): L.DivIcon {
  const count = cluster.getChildCount();
  let tierClass = 'trouve-cluster--sm';
  if (count > 90) {
    tierClass = 'trouve-cluster--lg';
  } else if (count >= 46) {
    tierClass = 'trouve-cluster--md';
  }

  return L.divIcon({
    className: 'trouve-cluster-wrapper',
    iconSize: [44, 44],
    iconAnchor: [22, 22],
    html: `<div class="trouve-cluster ${tierClass}">${count}</div>`,
  });
}

const USER_DIV_ICON = L.divIcon({
  className: 'trouve-user-wrapper',
  iconSize: [20, 20],
  iconAnchor: [10, 10],
  html: '<div class="trouve-user-dot" aria-label="Votre position"></div>',
});

interface ClusterLayerProps {
  items: ShopWithMeta[];
  selectedShopId: string | null;
  onSelectShop: (shopId: string) => void;
}

interface MarkerEntry {
  marker: L.Marker;
  category: ProductCategory;
}

function ShopClusterLayer({ items, selectedShopId, onSelectShop }: ClusterLayerProps) {
  const map = useMap();
  const clusterGroupRef = useRef<L.MarkerClusterGroup | null>(null);
  const markersByIdRef = useRef<Map<string, MarkerEntry>>(new Map());
  const selectedShopIdRef = useRef<string | null>(selectedShopId);
  const prevSelectedShopIdRef = useRef<string | null>(null);
  const onSelectRef = useRef(onSelectShop);
  onSelectRef.current = onSelectShop;
  selectedShopIdRef.current = selectedShopId;

  useEffect(() => {
    const group = L.markerClusterGroup({
      chunkedLoading: true,
      maxClusterRadius: 46,
      disableClusteringAtZoom: 16,
      spiderfyOnMaxZoom: true,
      showCoverageOnHover: false,
      iconCreateFunction: createClusterDivIcon,
    });

    clusterGroupRef.current = group;
    map.addLayer(group);

    return () => {
      map.removeLayer(group);
      clusterGroupRef.current = null;
      markersByIdRef.current.clear();
    };
  }, [map]);

  // Rebuild cluster layers ONLY when the set of shop IDs changes (never on sort-order changes from panning)
  useEffect(() => {
    const group = clusterGroupRef.current;
    if (!group) return;

    const existing = markersByIdRef.current;
    let membershipChanged = existing.size !== items.length;
    if (!membershipChanged) {
      for (const { shop } of items) {
        if (!existing.has(shop.id)) {
          membershipChanged = true;
          break;
        }
      }
    }
    if (!membershipChanged) return;

    group.clearLayers();
    existing.clear();

    const currentSelectedId = selectedShopIdRef.current;
    // Deterministic insertion order so cluster positions/counts never depend on distance sorting
    const stableItems = [...items].sort((a, b) => a.shop.id.localeCompare(b.shop.id));
    const markers: L.Marker[] = stableItems.map(({ shop }) => {
      const primaryCategory = shop.categories[0] ?? 'general';
      const isSelected = shop.id === currentSelectedId;
      const displayName = formatShopName(shop.name);
      const marker = L.marker([shop.latitude, shop.longitude], {
        icon: createShopDivIcon(primaryCategory, isSelected),
        title: displayName,
        alt: displayName,
        zIndexOffset: isSelected ? 600 : 0,
      });
      marker.on('click', () => {
        onSelectRef.current(shop.id);
      });
      existing.set(shop.id, { marker, category: primaryCategory });
      return marker;
    });

    group.addLayers(markers);
    prevSelectedShopIdRef.current = currentSelectedId;
  }, [items]);

  // O(1) selection update: touch ONLY the previous and newly selected markers
  useEffect(() => {
    const prevId = prevSelectedShopIdRef.current;
    if (prevId && prevId !== selectedShopId) {
      const prevEntry = markersByIdRef.current.get(prevId);
      if (prevEntry) {
        prevEntry.marker.setIcon(createShopDivIcon(prevEntry.category, false));
        prevEntry.marker.setZIndexOffset(0);
      }
    }

    if (selectedShopId) {
      const nextEntry = markersByIdRef.current.get(selectedShopId);
      if (nextEntry) {
        nextEntry.marker.setIcon(createShopDivIcon(nextEntry.category, true));
        nextEntry.marker.setZIndexOffset(600);
      }
    }

    prevSelectedShopIdRef.current = selectedShopId;
  }, [selectedShopId]);

  return null;
}

interface MapInstanceBridgeProps {
  onMapReady: (map: L.Map) => void;
  onUserMoveEnd: () => void;
  onViewportChange: (center: { lat: number; lng: number }, zoom: number) => void;
}

function MapInstanceBridge({
  onMapReady,
  onUserMoveEnd,
  onViewportChange,
}: MapInstanceBridgeProps) {
  const map = useMap();
  const onUserMoveEndRef = useRef(onUserMoveEnd);
  const onViewportChangeRef = useRef(onViewportChange);
  onUserMoveEndRef.current = onUserMoveEnd;
  onViewportChangeRef.current = onViewportChange;

  useEffect(() => {
    onMapReady(map);
    const container = map.getContainer();
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    observer.observe(container);

    let lastLat = Number.NaN;
    let lastLng = Number.NaN;
    let lastZoom = Number.NaN;

    const emitViewportIfChanged = () => {
      const center = map.getCenter();
      const zoom = map.getZoom();
      if (center.lat === lastLat && center.lng === lastLng && zoom === lastZoom) {
        return;
      }
      lastLat = center.lat;
      lastLng = center.lng;
      lastZoom = zoom;
      onViewportChangeRef.current({ lat: center.lat, lng: center.lng }, zoom);
    };

    emitViewportIfChanged();

    const handleMoveEnd = () => {
      emitViewportIfChanged();
      onUserMoveEndRef.current();
    };

    const handleZoomEnd = () => {
      emitViewportIfChanged();
    };

    map.on('moveend', handleMoveEnd);
    map.on('zoomend', handleZoomEnd);

    return () => {
      observer.disconnect();
      map.off('moveend', handleMoveEnd);
      map.off('zoomend', handleZoomEnd);
    };
  }, [map, onMapReady]);

  return null;
}

export interface MapViewProps {
  region: RegionConfig;
  items: ShopWithMeta[];
  selectedShopId: string | null;
  onSelectShop: (shopId: string) => void;
  userPosition: GeoPosition | null;
  gpsStatus: GeolocationStatus;
  onRequestLocation: () => void;
  onSwitchToList: () => void;
  mapBoundsActive?: boolean;
  onApplyMapBounds?: (bounds: MapBounds) => void;
  onClearMapBounds: () => void;
  onMapCenterChange?: (center: { lat: number; lng: number }, zoom: number) => void;
  hideResultsDock?: boolean;
  // Backwards-compatible aliases currently passed by App.tsx
  activeMapBounds?: MapBounds | null;
  onSearchInBounds?: (bounds: MapBounds) => void;
  flyToUserTrigger?: number;
}

export function MapView({
  region,
  items,
  selectedShopId,
  onSelectShop,
  userPosition,
  gpsStatus,
  onRequestLocation,
  onSwitchToList,
  mapBoundsActive,
  onApplyMapBounds,
  onClearMapBounds,
  onMapCenterChange,
  hideResultsDock = false,
  activeMapBounds,
  onSearchInBounds,
  flyToUserTrigger = 0,
}: MapViewProps) {
  const isMapBoundsActive =
    mapBoundsActive ?? (activeMapBounds !== undefined && activeMapBounds !== null);
  const applyMapBounds = onApplyMapBounds ?? onSearchInBounds;

  const mapRef = useRef<L.Map | null>(null);
  const initialRegionRef = useRef(region);
  const prevRegionIdRef = useRef<RegionId>(region.id);
  const hasCenteredOnUserRef = useRef(false);
  const programmaticMoveRef = useRef(false);
  const lastFlownShopIdRef = useRef<string | null>(null);
  const onMapCenterChangeRef = useRef(onMapCenterChange);
  onMapCenterChangeRef.current = onMapCenterChange;

  const [webglSupported] = useState<boolean>(() => isWebGLSupported());
  const [mapReady, setMapReady] = useState(false);
  const [areaDirty, setAreaDirty] = useState(false);
  const [currentZoom, setCurrentZoom] = useState<number>(region.defaultZoom);

  const runProgrammaticFly = useCallback((fn: (map: L.Map) => void) => {
    const map = mapRef.current;
    if (!map) return;
    programmaticMoveRef.current = true;
    fn(map);
  }, []);

  const handleMapReady = useCallback((map: L.Map) => {
    mapRef.current = map;
    setMapReady(true);
  }, []);

  const handleUserMoveEnd = useCallback(() => {
    if (programmaticMoveRef.current) {
      programmaticMoveRef.current = false;
      return;
    }
    setAreaDirty(true);
  }, []);

  const handleViewportChange = useCallback(
    (center: { lat: number; lng: number }, zoom: number) => {
      setCurrentZoom(zoom);
      onMapCenterChangeRef.current?.(center, zoom);
    },
    []
  );

  // Fly smoothly to the new region whenever the active region changes
  useEffect(() => {
    if (!mapReady) return;
    if (prevRegionIdRef.current === region.id) return;

    prevRegionIdRef.current = region.id;
    lastFlownShopIdRef.current = null;
    setAreaDirty(false);
    runProgrammaticFly((map) => {
      map.flyTo(region.center, region.defaultZoom, { duration: 0.7 });
    });
  }, [region.id, region.center, region.defaultZoom, mapReady, runProgrammaticFly]);

  // Auto-fly to user GPS only when reasonably near the active region (<= 100 km)
  useEffect(() => {
    if (!userPosition || !mapReady || hasCenteredOnUserRef.current || selectedShopId) {
      return;
    }
    const distFromRegionCenter = calculateDistanceMeters(
      userPosition.lat,
      userPosition.lng,
      region.center[0],
      region.center[1]
    );
    if (distFromRegionCenter > AUTO_FLY_USER_MAX_DISTANCE_METERS) {
      return;
    }
    hasCenteredOnUserRef.current = true;
    runProgrammaticFly((map) => {
      map.flyTo([userPosition.lat, userPosition.lng], 13, { duration: 0.7 });
    });
  }, [userPosition, mapReady, selectedShopId, region.center, runProgrammaticFly]);

  useEffect(() => {
    if (!flyToUserTrigger || !userPosition || !mapReady) return;
    hasCenteredOnUserRef.current = true;
    runProgrammaticFly((map) => {
      map.flyTo([userPosition.lat, userPosition.lng], Math.max(map.getZoom(), 14), {
        duration: 0.65,
      });
    });
  }, [flyToUserTrigger, userPosition, mapReady, runProgrammaticFly]);

  useEffect(() => {
    if (!selectedShopId) {
      lastFlownShopIdRef.current = null;
      return;
    }
    if (!mapReady || !mapRef.current) return;
    if (lastFlownShopIdRef.current === selectedShopId) return;

    const match = items.find((i) => i.shop.id === selectedShopId);
    if (!match) return;

    lastFlownShopIdRef.current = selectedShopId;
    const map = mapRef.current;
    const target: [number, number] = [match.shop.latitude, match.shop.longitude];
    const targetZoom = Math.max(map.getZoom(), 15);
    const size = map.getSize();
    const isMobileViewport = size.x < 768;
    const point = map.latLngToContainerPoint(target);
    const isCoveredByMobileSheet =
      isMobileViewport && size.y > 420 && point.y > size.y - MOBILE_SHEET_CLEARANCE_PX - 24;

    if (!map.getBounds().contains(target) || map.getZoom() < 14 || isCoveredByMobileSheet) {
      runProgrammaticFly((m) => {
        if (isMobileViewport && size.y > 420) {
          const offsetPx = Math.round(MOBILE_SHEET_CLEARANCE_PX / 2);
          const projected = m.project(target, targetZoom);
          const adjustedCenter = m.unproject(projected.add([0, offsetPx]), targetZoom);
          m.flyTo(adjustedCenter, targetZoom, { duration: 0.55 });
        } else {
          m.flyTo(target, targetZoom, { duration: 0.55 });
        }
      });
    }
  }, [selectedShopId, items, mapReady, runProgrammaticFly]);

  const handleRecenterGps = () => {
    if (userPosition && mapRef.current) {
      runProgrammaticFly((map) => {
        map.flyTo([userPosition.lat, userPosition.lng], 14, { duration: 0.6 });
      });
    } else {
      hasCenteredOnUserRef.current = false;
      onRequestLocation();
    }
  };

  const handleResetRegion = () => {
    setAreaDirty(false);
    runProgrammaticFly((map) => {
      map.flyTo(region.center, region.defaultZoom, { duration: 0.6 });
    });
  };

  const handleBackToRegion = () => {
    setAreaDirty(false);
    if (isMapBoundsActive) {
      onClearMapBounds();
    }
    runProgrammaticFly((map) => {
      map.flyTo(region.center, region.defaultZoom, { duration: 0.65 });
    });
  };

  const handleSearchAreaClick = () => {
    const map = mapRef.current;
    if (!map) return;
    const bounds = map.getBounds();
    setAreaDirty(false);
    applyMapBounds?.({
      south: bounds.getSouth(),
      west: bounds.getWest(),
      north: bounds.getNorth(),
      east: bounds.getEast(),
    });
  };

  const handleClearAreaClick = () => {
    setAreaDirty(false);
    onClearMapBounds();
  };

  const showRegionReturnBtn = currentZoom >= NEIGHBOURHOOD_RETURN_MIN_ZOOM;
  const regionReturnLabel = getRegionReturnLabel(region.id);

  const countLabel =
    items.length === 0
      ? 'Aucune boutique trouvée'
      : items.length === 1
        ? '1 boutique trouvée'
        : `${items.length} boutiques trouvées`;

  const wrapperClasses = [
    'map-wrapper',
    webglSupported ? 'map-wrapper--vector' : '',
    selectedShopId ? 'map-wrapper--has-sheet' : '',
    !hideResultsDock ? 'map-wrapper--has-dock' : '',
    showRegionReturnBtn ? 'map-wrapper--has-return' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={wrapperClasses}>
      <MapContainer
        center={initialRegionRef.current.center}
        zoom={initialRegionRef.current.defaultZoom}
        minZoom={8}
        maxZoom={20}
        zoomControl={false}
        className="map-container"
      >
        <MapInstanceBridge
          onMapReady={handleMapReady}
          onUserMoveEnd={handleUserMoveEnd}
          onViewportChange={handleViewportChange}
        />
        <VectorBaseLayer webglSupported={webglSupported} />

        <ShopClusterLayer
          items={items}
          selectedShopId={selectedShopId}
          onSelectShop={onSelectShop}
        />

        {userPosition && (
          <>
            <Circle
              center={[userPosition.lat, userPosition.lng]}
              radius={Math.min(userPosition.accuracy, 500)}
              pathOptions={{
                color: '#2563EB',
                fillColor: '#2563EB',
                fillOpacity: 0.12,
                weight: 1,
              }}
            />
            <Marker position={[userPosition.lat, userPosition.lng]} icon={USER_DIV_ICON} />
          </>
        )}
      </MapContainer>

      {showRegionReturnBtn && (
        <button
          type="button"
          className="map-return-btn"
          onClick={handleBackToRegion}
          aria-label={`Revenir à la vue ${regionReturnLabel}`}
        >
          <ArrowLeft size={14} aria-hidden="true" />
          <span>{regionReturnLabel}</span>
        </button>
      )}

      {(areaDirty || isMapBoundsActive) && (
        <div className="map-area-actions">
          {areaDirty && (
            <button
              type="button"
              className="map-area-pill"
              onClick={handleSearchAreaClick}
            >
              <Search size={14} aria-hidden="true" />
              <span>Chercher dans cette zone</span>
            </button>
          )}
          {isMapBoundsActive && (
            <button
              type="button"
              className="map-area-pill map-area-pill--active"
              onClick={handleClearAreaClick}
              aria-label="Désactiver le filtre de zone de la carte"
            >
              <span>Zone active</span>
              <X size={14} className="map-area-pill__close" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      <div className="map-controls" role="group" aria-label="Contrôles de la carte">
        <button
          type="button"
          className={`map-control-btn ${gpsStatus === 'granted' ? 'map-control-btn--active' : ''}`}
          onClick={handleRecenterGps}
          aria-label="Recentrer sur ma position"
        >
          <Crosshair size={20} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="map-control-btn"
          onClick={handleResetRegion}
          aria-label={`Réinitialiser la vue sur ${region.name}`}
        >
          <RotateCcw size={19} aria-hidden="true" />
        </button>
      </div>

      {!hideResultsDock && (
        <div className="results-dock" aria-live="polite">
          <div>
            <div className="results-dock__eyebrow">{countLabel}</div>
            <div className="results-dock__sub">
              {userPosition ? 'Triées par proximité GPS' : region.name}
            </div>
          </div>

          <button type="button" className="results-dock__btn" onClick={onSwitchToList}>
            <List size={15} aria-hidden="true" />
            <span>Liste</span>
          </button>
        </div>
      )}
    </div>
  );
}
