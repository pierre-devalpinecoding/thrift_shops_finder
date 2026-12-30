import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import L from 'leaflet';
import 'leaflet.markercluster';
import { Crosshair, List, RotateCcw, Search, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Circle, MapContainer, Marker, TileLayer, useMap } from 'react-leaflet';
import type { GeoPosition, GeolocationStatus } from '../../hooks/useGeolocation';
import type { RegionConfig, RegionId } from '../../types/region';
import { CATEGORY_MAP, type ProductCategory } from '../../types/shop';
import { calculateDistanceMeters } from '../../utils/distance';
import type { MapBounds, ShopWithMeta } from '../../utils/filterShops';
import { getCategoryMarkerSvg } from '../CategoryIcon';

const AUTO_FLY_USER_MAX_DISTANCE_METERS = 100_000;

function createShopDivIcon(category: ProductCategory, isSelected: boolean): L.DivIcon {
  const color = CATEGORY_MAP[category]?.color ?? CATEGORY_MAP.general.color;
  const svg = getCategoryMarkerSvg(category);
  const selectedClass = isSelected ? 'trouve-marker--selected' : '';

  return L.divIcon({
    className: 'trouve-marker-wrapper',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `<div class="trouve-marker ${selectedClass}" style="background-color:${color}">${svg}</div>`,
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
      spiderfyOnMaxZoom: true,
      showCoverageOnHover: false,
      iconCreateFunction: (cluster) => {
        const count = cluster.getChildCount();
        return L.divIcon({
          className: 'trouve-cluster-wrapper',
          iconSize: [36, 36],
          iconAnchor: [18, 18],
          html: `<div class="trouve-cluster">${count}</div>`,
        });
      },
    });

    clusterGroupRef.current = group;
    map.addLayer(group);

    return () => {
      map.removeLayer(group);
      clusterGroupRef.current = null;
      markersByIdRef.current.clear();
    };
  }, [map]);

  // Rebuild cluster layers ONLY when items changes
  useEffect(() => {
    const group = clusterGroupRef.current;
    if (!group) return;

    group.clearLayers();
    markersByIdRef.current.clear();

    const currentSelectedId = selectedShopIdRef.current;
    const markers: L.Marker[] = items.map(({ shop }) => {
      const primaryCategory = shop.categories[0] ?? 'general';
      const isSelected = shop.id === currentSelectedId;
      const marker = L.marker([shop.latitude, shop.longitude], {
        icon: createShopDivIcon(primaryCategory, isSelected),
        title: shop.name,
        alt: shop.name,
        zIndexOffset: isSelected ? 500 : 0,
      });
      marker.on('click', () => {
        onSelectRef.current(shop.id);
      });
      markersByIdRef.current.set(shop.id, { marker, category: primaryCategory });
      return marker;
    });

    group.addLayers(markers);
    prevSelectedShopIdRef.current = currentSelectedId;
  }, [items]);

  // Lightweight selection update: touch ONLY the previous and newly selected markers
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
        nextEntry.marker.setZIndexOffset(500);
      }
    }

    prevSelectedShopIdRef.current = selectedShopId;
  }, [selectedShopId]);

  return null;
}

interface MapResizeHandlerProps {
  onMapReady: (map: L.Map) => void;
  onUserMoveEnd: () => void;
}

function MapInstanceBridge({ onMapReady, onUserMoveEnd }: MapResizeHandlerProps) {
  const map = useMap();
  const onUserMoveEndRef = useRef(onUserMoveEnd);
  onUserMoveEndRef.current = onUserMoveEnd;

  useEffect(() => {
    onMapReady(map);
    const container = map.getContainer();
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    observer.observe(container);

    const handleMoveEnd = () => {
      onUserMoveEndRef.current();
    };
    map.on('moveend', handleMoveEnd);

    return () => {
      observer.disconnect();
      map.off('moveend', handleMoveEnd);
    };
  }, [map, onMapReady]);

  return null;
}

interface MapViewProps {
  region: RegionConfig;
  items: ShopWithMeta[];
  selectedShopId: string | null;
  onSelectShop: (shopId: string) => void;
  userPosition: GeoPosition | null;
  gpsStatus: GeolocationStatus;
  onRequestLocation: () => void;
  onSwitchToList: () => void;
  activeMapBounds: MapBounds | null;
  onSearchInBounds: (bounds: MapBounds) => void;
  onClearMapBounds: () => void;
  flyToUserTrigger?: number;
  hideResultsDock?: boolean;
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
  activeMapBounds,
  onSearchInBounds,
  onClearMapBounds,
  flyToUserTrigger = 0,
  hideResultsDock = false,
}: MapViewProps) {
  const mapRef = useRef<L.Map | null>(null);
  const initialRegionRef = useRef(region);
  const prevRegionIdRef = useRef<RegionId>(region.id);
  const hasCenteredOnUserRef = useRef(false);
  const programmaticMoveRef = useRef(false);
  const lastFlownShopIdRef = useRef<string | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [areaDirty, setAreaDirty] = useState(false);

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
      map.flyTo([userPosition.lat, userPosition.lng], Math.max(map.getZoom(), 14), { duration: 0.65 });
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
    if (!map.getBounds().contains(target) || map.getZoom() < 14) {
      runProgrammaticFly((m) => {
        m.flyTo(target, targetZoom, { duration: 0.55 });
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
    runProgrammaticFly((map) => {
      map.flyTo(region.center, region.defaultZoom, { duration: 0.6 });
    });
  };

  const handleSearchAreaClick = () => {
    const map = mapRef.current;
    if (!map) return;
    const bounds = map.getBounds();
    setAreaDirty(false);
    onSearchInBounds({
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

  const countLabel =
    items.length === 0
      ? 'Aucune boutique trouvée'
      : items.length === 1
        ? '1 boutique trouvée'
        : `${items.length} boutiques trouvées`;

  return (
    <div className="map-wrapper">
      <MapContainer
        center={initialRegionRef.current.center}
        zoom={initialRegionRef.current.defaultZoom}
        minZoom={8}
        maxZoom={20}
        zoomControl={false}
        className="map-container"
      >
        <MapInstanceBridge onMapReady={handleMapReady} onUserMoveEnd={handleUserMoveEnd} />
        <TileLayer
          url="https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png"
          maxZoom={20}
          attribution='données © <a href="https://osm.org/copyright">OpenStreetMap</a>/ODbL - rendu <a href="https://openstreetmap.fr">OSM France</a>'
        />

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

      {(areaDirty || activeMapBounds !== null) && (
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
          {activeMapBounds !== null && (
            <button
              type="button"
              className="map-area-pill map-area-pill--active"
              onClick={handleClearAreaClick}
              aria-label="Désactiver le filtre de zone de la carte"
            >
              <span>Zone de la carte active</span>
              <X size={14} aria-hidden="true" />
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
