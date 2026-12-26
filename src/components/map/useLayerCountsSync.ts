'use client';

import { useEffect } from 'react';
import {
  filterCompanies,
  filterPois,
  filterRoads,
  getMatchingWardCodes,
  loadCompanies,
  loadPois,
  loadProvinceBoundary,
  loadRoads,
  loadWardBoundaries,
  loadWardDemographics,
} from '@/lib/marketData';
import { useMapStore } from '@/store/useMapStore';

/**
 * Keeps `LayerControl` badge counts synchronized with active multi-criteria
 * filters for all 6 layers, even when individual layer components are toggled
 * off and unmounted.
 */
export function useLayerCountsSync(): void {
  const filters = useMapStore((s) => s.filters);
  const setLayerCount = useMapStore((s) => s.setLayerCount);

  useEffect(() => {
    let cancelled = false;

    void Promise.all([
      loadProvinceBoundary(),
      loadWardBoundaries(),
      loadWardDemographics(),
      loadRoads(),
      loadPois(),
      loadCompanies(),
    ])
      .then(([province, wards, demographics, roads, pois, companies]) => {
        if (cancelled) return;
        const matchingWards = getMatchingWardCodes(wards, demographics, filters);
        setLayerCount('provinceBoundary', province.features.length);
        setLayerCount('wardBoundaries', matchingWards.size);
        setLayerCount('wardPopulation', matchingWards.size);
        setLayerCount('roads', filterRoads(roads, filters).features.length);
        setLayerCount('pois', filterPois(pois, filters).features.length);
        setLayerCount('companies', filterCompanies(companies, filters).features.length);
      })
      .catch((err) => {
        if (!cancelled) {
          console.error('Failed to synchronize layer counts:', err);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [filters, setLayerCount]);
}
