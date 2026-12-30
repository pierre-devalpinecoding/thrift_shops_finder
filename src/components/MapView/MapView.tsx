import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import L from 'leaflet';
import 'leaflet.markercluster';
import { Crosshair, List, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useRef } from 'react';
import { Circle, MapContainer, Marker, TileLayer, useMap } from 'react-leaflet';
import type { GeoPosition, GeolocationStatus } from '../../hooks/useGeolocation';
import { CATEGORY_MAP, type ProductCategory } from '../../types/shop';
import type { ShopWithMeta } from '../../utils/filterShops';
import { getCategoryMarkerSvg } from '../CategoryIcon';

const PARIS_CENTER: [number, number] = [48.8566, 2.3522];
const DEFAULT_ZOOM = 12;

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

function ShopClusterLayer({ items, selectedShopId, onSelectShop }: ClusterLayerProps) {
  const map = useMap();
  const clusterGroupRef = useRef<L.MarkerClusterGroup | null>(null);
  const onSelectRef = useRef(onSelectShop);
  onSelectRef.current = onSelectShop;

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
    };
  }, [map]);

  useEffect(() => {
    const group = clusterGroupRef.current;
    if (!group) return;

    group.clearLayers();
    const markers: L.Marker[] = items.map(({ shop }) => {
      const primaryCategory = shop.categories[0] ?? 'general';
      const isSelected = shop.id === selectedShopId;
      const marker = L.marker([shop.latitude, shop.longitude], {
        icon: createShopDivIcon(primaryCategory, isSelected),
        title: shop.name,
        alt: shop.name,
        zIndexOffset: isSelected ? 500 : 0,
      });
      marker.on('click', () => {
        onSelectRef.current(shop.id);
      });
      return marker;
    });

    group.addLayers(markers);
  }, [items, selectedShopId]);

  return null;
}

interface MapResizeHandlerProps {
  onMapReady: (map: L.Map) => void;
}

function MapInstanceBridge({ onMapReady }: MapResizeHandlerProps) {
  const map = useMap();

  useEffect(() => {
    onMapReady(map);
    const container = map.getContainer();
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [map, onMapReady]);

  return null;
}

interface MapViewProps {
  items: ShopWithMeta[];
  selectedShopId: string | null;
  onSelectShop: (shopId: string) => void;
  userPosition: GeoPosition | null;
  gpsStatus: GeolocationStatus;
  onRequestLocation: () => void;
  onSwitchToList: () => void;
  hideResultsDock?: boolean;
}

export function MapView({
  items,
  selectedShopId,
  onSelectShop,
  userPosition,
  gpsStatus,
  onRequestLocation,
  onSwitchToList,
  hideResultsDock = false,
}: MapViewProps) {
  const mapRef = useRef<L.Map | null>(null);
  const hasCenteredOnUserRef = useRef(false);

  const handleMapReady = useCallback((map: L.Map) => {
    mapRef.current = map;
  }, []);

  useEffect(() => {
    if (userPosition && mapRef.current && !hasCenteredOnUserRef.current) {
      hasCenteredOnUserRef.current = true;
      mapRef.current.flyTo([userPosition.lat, userPosition.lng], 13, { duration: 0.7 });
    }
  }, [userPosition]);

  useEffect(() => {
    if (!selectedShopId || !mapRef.current) return;
    const match = items.find((i) => i.shop.id === selectedShopId);
    if (!match) return;
    const map = mapRef.current;
    const target: [number, number] = [match.shop.latitude, match.shop.longitude];
    const targetZoom = Math.max(map.getZoom(), 15);
    if (!map.getBounds().contains(target) || map.getZoom() < 14) {
      map.flyTo(target, targetZoom, { duration: 0.55 });
    }
  }, [selectedShopId, items]);

  const handleRecenterGps = () => {
    if (userPosition && mapRef.current) {
      mapRef.current.flyTo([userPosition.lat, userPosition.lng], 14, { duration: 0.6 });
    } else {
      hasCenteredOnUserRef.current = false;
      onRequestLocation();
    }
  };

  const handleResetParis = () => {
    mapRef.current?.flyTo(PARIS_CENTER, DEFAULT_ZOOM, { duration: 0.6 });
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
        center={PARIS_CENTER}
        zoom={DEFAULT_ZOOM}
        minZoom={9}
        maxZoom={20}
        zoomControl={false}
        className="map-container"
      >
        <MapInstanceBridge onMapReady={handleMapReady} />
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
          onClick={handleResetParis}
          aria-label="Réinitialiser la vue sur Paris et Île-de-France"
        >
          <RotateCcw size={19} aria-hidden="true" />
        </button>
      </div>

      {!hideResultsDock && (
        <div className="results-dock" aria-live="polite">
          <div>
            <div className="results-dock__eyebrow">{countLabel}</div>
            <div className="results-dock__sub">
              {userPosition
                ? 'Triées par proximité GPS'
                : 'Paris & Île-de-France'}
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
