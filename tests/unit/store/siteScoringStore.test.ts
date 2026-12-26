import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { useMapStore } from '@/store/useMapStore';
import { useSiteScoringStore } from '@/store/useSiteScoringStore';
import type { ConcentricSiteAnalysisResult } from '@/types/site-selection';

function makeSite(
  center: [number, number],
  score: number,
  tag: string,
): ConcentricSiteAnalysisResult {
  return {
    center,
    radiusKm: 3,
    estimatedPopulation: 50_000,
    competitorCount: 2,
    logisticsHubCount: 3,
    companyCount: 25,
    roadLengthKm: 18,
    roadSegmentsCount: 80,
    businessDensity: 0.88,
    suitabilityScore: score,
    isExclusionTriggered: false,
    resolvedRegionCode: '19750',
    resolvedRegionName: tag,
    resolvedDensity: 8000,
    rings: [
      {
        ring: 1,
        minKm: 0,
        maxKm: 1,
        areaKm2: Math.PI,
        estimatedPopulation: 10_000,
        logisticsCount: 1,
        competitorCount: 1,
        companyCount: 10,
        roadLengthKm: 5,
        roadSegmentsCount: 20,
        decayPopulationWeight: 1,
        decayBusinessWeight: 1,
        decayLogisticsWeight: 1,
        decayCompetitionWeight: 1,
      },
      {
        ring: 2,
        minKm: 1,
        maxKm: 2,
        areaKm2: 3 * Math.PI,
        estimatedPopulation: 20_000,
        logisticsCount: 1,
        competitorCount: 1,
        companyCount: 10,
        roadLengthKm: 7,
        roadSegmentsCount: 30,
        decayPopulationWeight: 0.7,
        decayBusinessWeight: 0.7,
        decayLogisticsWeight: 0.6,
        decayCompetitionWeight: 0.5,
      },
      {
        ring: 3,
        minKm: 2,
        maxKm: 3,
        areaKm2: 5 * Math.PI,
        estimatedPopulation: 20_000,
        logisticsCount: 1,
        competitorCount: 0,
        companyCount: 5,
        roadLengthKm: 6,
        roadSegmentsCount: 30,
        decayPopulationWeight: 0.4,
        decayBusinessWeight: 0.4,
        decayLogisticsWeight: 0.3,
        decayCompetitionWeight: 0.2,
      },
    ],
    normalized: {
      rawAdjustedPopulation: 32_000,
      rawAdjustedBusiness: 19,
      rawAdjustedLogistics: 1.9,
      rawAdjustedCompetition: 1.5,
      dNorm: 23.48,
      bNorm: 100,
      lNorm: 31.67,
      cNorm: 18.75,
    },
    weights: {
      population: 0.35,
      businessDensity: 0.25,
      logistics: 0.25,
      competition: 0.15,
    },
    recommendations: [],
    nearestLogistics: {
      id: `log-${tag}`,
      name: `Hub ${tag}`,
      category: 'logistics',
      coordinates: center,
      distanceKm: 0.4,
    },
  };
}

describe('useSiteScoringStore — dual-slot comparison & address state', () => {
  beforeEach(() => {
    useSiteScoringStore.getState().clearSiteAnalysis();
    useSiteScoringStore.getState().resetWeights();
    useMapStore.getState().setLanguage('vi');
  });

  it('syncs detailedResult and useMapStore.siteAnalysisResult with siteA only', () => {
    const siteA = makeSite([107.59, 16.46], 70, 'A');
    const siteB = makeSite([107.62, 16.48], 55, 'B');

    useSiteScoringStore.getState().setSiteForSlot('A', siteA);
    assert.equal(useSiteScoringStore.getState().siteA, siteA);
    assert.equal(useSiteScoringStore.getState().detailedResult, siteA);
    assert.equal(useMapStore.getState().siteAnalysisResult?.totalScore, 70);

    useSiteScoringStore.getState().setSiteForSlot('B', siteB);
    assert.equal(useSiteScoringStore.getState().siteB, siteB);
    assert.equal(useSiteScoringStore.getState().detailedResult, siteA);
    assert.equal(useMapStore.getState().siteAnalysisResult?.totalScore, 70);
  });

  it('manages slot addresses and resets only on coordinate change', () => {
    const siteA1 = makeSite([107.59, 16.46], 70, 'A1');
    const siteA1Same = makeSite([107.59, 16.46], 75, 'A1-recomputed');
    const siteA2 = makeSite([107.6, 16.47], 65, 'A2');

    useSiteScoringStore.getState().setSiteForSlot('A', siteA1);
    useSiteScoringStore
      .getState()
      .setSlotAddress('A', 'resolved', '12 Lê Lợi, Huế');
    useSiteScoringStore
      .getState()
      .setSlotAddress('B', 'resolved', '99 Hùng Vương, Huế');

    // Same center preserves addressA
    useSiteScoringStore.getState().setSiteForSlot('A', siteA1Same);
    assert.deepEqual(useSiteScoringStore.getState().addressA, {
      status: 'resolved',
      text: '12 Lê Lợi, Huế',
    });

    // Different center resets addressA without touching addressB
    useSiteScoringStore.getState().setSiteForSlot('A', siteA2);
    assert.deepEqual(useSiteScoringStore.getState().addressA, {
      status: 'idle',
      text: null,
    });
    assert.deepEqual(useSiteScoringStore.getState().addressB, {
      status: 'resolved',
      text: '99 Hùng Vương, Huế',
    });
  });

  it('transitions compare mode and active slot cleanly', () => {
    useSiteScoringStore.getState().startCompareMode();
    assert.equal(useSiteScoringStore.getState().isCompareMode, true);
    assert.equal(useSiteScoringStore.getState().activeCompareSlot, 'A');

    useSiteScoringStore.getState().exitCompareMode();
    assert.equal(useSiteScoringStore.getState().isCompareMode, false);
    assert.equal(useSiteScoringStore.getState().activeCompareSlot, 'A');

    useSiteScoringStore
      .getState()
      .setSiteForSlot('A', makeSite([107.59, 16.46], 70, 'A'));
    useSiteScoringStore.getState().startCompareMode();
    assert.equal(useSiteScoringStore.getState().isCompareMode, true);
    assert.equal(useSiteScoringStore.getState().activeCompareSlot, 'B');
  });

  it('swaps siteA/siteB and their addresses while keeping detailedResult and map summary synced', () => {
    const siteA = makeSite([107.59, 16.46], 70, 'A');
    const siteB = makeSite([107.62, 16.48], 55, 'B');

    useSiteScoringStore.getState().setSiteForSlot('A', siteA);
    useSiteScoringStore.getState().setSiteForSlot('B', siteB);
    useSiteScoringStore.getState().setSlotAddress('A', 'resolved', 'Addr A');
    useSiteScoringStore.getState().setSlotAddress('B', 'fallback', null);

    useSiteScoringStore.getState().swapSites();
    const state = useSiteScoringStore.getState();
    assert.equal(state.siteA, siteB);
    assert.equal(state.siteB, siteA);
    assert.equal(state.detailedResult, siteB);
    assert.deepEqual(state.addressA, { status: 'fallback', text: null });
    assert.deepEqual(state.addressB, { status: 'resolved', text: 'Addr A' });
    assert.equal(useMapStore.getState().siteAnalysisResult?.totalScore, 55);
  });

  it('recomputes both sites on recomputeAllSites and preserves nearestLogistics', () => {
    const siteA = makeSite([107.59, 16.46], 40, 'A');
    const siteB = makeSite([107.62, 16.48], 40, 'B');
    useSiteScoringStore.getState().setSiteForSlot('A', siteA);
    useSiteScoringStore.getState().setSiteForSlot('B', siteB);

    const highWeights = {
      population: 1,
      businessDensity: 1,
      logistics: 1,
      competition: 0,
    };
    useSiteScoringStore.getState().recomputeAllSites(highWeights, 'en');

    const state = useSiteScoringStore.getState();
    assert.ok(state.siteA && state.siteA.suitabilityScore > 40);
    assert.ok(state.siteB && state.siteB.suitabilityScore > 40);
    assert.equal(state.detailedResult?.suitabilityScore, state.siteA.suitabilityScore);
    assert.equal(state.siteA.nearestLogistics?.id, 'log-A');
    assert.equal(state.siteB.nearestLogistics?.id, 'log-B');
    assert.equal(
      useMapStore.getState().siteAnalysisResult?.totalScore,
      state.siteA.suitabilityScore,
    );
  });

  it('clears all dual-slot, address, compare, and map summary state on clearSiteAnalysis', () => {
    useSiteScoringStore
      .getState()
      .setSiteForSlot('A', makeSite([107.59, 16.46], 70, 'A'));
    useSiteScoringStore
      .getState()
      .setSiteForSlot('B', makeSite([107.62, 16.48], 55, 'B'));
    useSiteScoringStore.getState().setSlotAddress('A', 'resolved', 'Addr A');
    useSiteScoringStore.getState().setSlotAddress('B', 'resolved', 'Addr B');
    useSiteScoringStore.getState().startCompareMode();

    useSiteScoringStore.getState().clearSiteAnalysis();
    const state = useSiteScoringStore.getState();
    assert.equal(state.detailedResult, null);
    assert.equal(state.siteA, null);
    assert.equal(state.siteB, null);
    assert.deepEqual(state.addressA, { status: 'idle', text: null });
    assert.deepEqual(state.addressB, { status: 'idle', text: null });
    assert.equal(state.isCompareMode, false);
    assert.equal(state.activeCompareSlot, 'A');
    assert.equal(useMapStore.getState().siteAnalysisResult, null);
  });
});
