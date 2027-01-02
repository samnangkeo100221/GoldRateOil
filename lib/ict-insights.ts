import {
  OHLCPoint,
  buildOHLC,
  calcBollingerSeries,
  calcEMA,
  calcMACD,
  calcRSI,
  detectDealingRangeAndMSS,
  detectFVG,
  detectKillzone,
  detectLiquiditySweep,
  detectMarketStructureShift,
  detectOrderBlock,
  detectPDHPDLAndEqualLevels,
} from './indicators';

export type MarketBias = 'BULLISH' | 'BEARISH' | 'NEUTRAL';

export interface IctConceptInsight {
  id: string;
  conceptEn: string;
  conceptKm: string;
  bias: MarketBias;
  statusKm: string;
  statusEn: string;
  detailKm: string;
  detailEn: string;
  keyLevelLabel: string;
  guideKm: string;
  guideEn: string;
}

export interface TechnicalIndicatorRow {
  id: string;
  name: string;
  valueLabel: string;
  bias: MarketBias;
  signalKm: string;
  signalEn: string;
}

export interface IctInsightsReport {
  assetKey: 'gold' | 'forex' | 'fuel';
  assetTitleKm: string;
  assetTitleEn: string;
  unitLabel: string;
  decimals: number;
  hasData: boolean;
  currentPrice: number | null;
  overallBias: MarketBias;
  bullishCount: number;
  bearishCount: number;
  neutralCount: number;
  killzoneLabel: string;
  killzoneActive: boolean;
  dealingZone: 'DISCOUNT' | 'PREMIUM' | 'EQUILIBRIUM';
  equilibrium: number | null;
  pdh: number | null;
  pdl: number | null;
  eqh: number | null;
  eql: number | null;
  concepts: IctConceptInsight[];
  indicators: TechnicalIndicatorRow[];
}

function fmt(value: number | null | undefined, decimals: number): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '--';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function sigToBias(sig: 'BUY' | 'SELL' | 'NEUTRAL'): MarketBias {
  if (sig === 'BUY') return 'BULLISH';
  if (sig === 'SELL') return 'BEARISH';
  return 'NEUTRAL';
}

export function buildIctInsightsReport(params: {
  assetKey: 'gold' | 'forex' | 'fuel';
  assetTitleKm: string;
  assetTitleEn: string;
  unitLabel: string;
  decimals: number;
  prices: number[];
  ohlc?: OHLCPoint[];
}): IctInsightsReport {
  const {
    assetKey,
    assetTitleKm,
    assetTitleEn,
    unitLabel,
    decimals,
    prices,
    ohlc,
  } = params;

  const kz = detectKillzone();
  const cleanPrices = (prices || []).filter(
    (v) => typeof v === 'number' && Number.isFinite(v) && v > 0
  );

  if (cleanPrices.length < 5) {
    return {
      assetKey,
      assetTitleKm,
      assetTitleEn,
      unitLabel,
      decimals,
      hasData: false,
      currentPrice: cleanPrices[cleanPrices.length - 1] ?? null,
      overallBias: 'NEUTRAL',
      bullishCount: 0,
      bearishCount: 0,
      neutralCount: 0,
      killzoneLabel: kz.label,
      killzoneActive: !kz.label.toLowerCase().includes('off'),
      dealingZone: 'EQUILIBRIUM',
      equilibrium: null,
      pdh: null,
      pdl: null,
      eqh: null,
      eql: null,
      concepts: [],
      indicators: [],
    };
  }

  const candles =
    ohlc && ohlc.length === cleanPrices.length
      ? ohlc
      : buildOHLC(cleanPrices);
  const currentPrice = cleanPrices[cleanPrices.length - 1];

  const mss = detectMarketStructureShift(cleanPrices, candles);
  const sweep = detectLiquiditySweep(cleanPrices, decimals, candles);
  const fvg = detectFVG(cleanPrices, decimals, candles);
  const ob = detectOrderBlock(cleanPrices, decimals, candles);
  const range = detectDealingRangeAndMSS(cleanPrices, decimals, candles);
  const liq = detectPDHPDLAndEqualLevels(cleanPrices, candles);

  const ema9Arr = calcEMA(cleanPrices, Math.min(9, cleanPrices.length));
  const ema21Arr = calcEMA(cleanPrices, Math.min(21, cleanPrices.length));
  const ema50Arr = calcEMA(cleanPrices, Math.min(50, cleanPrices.length));
  const ema9 = ema9Arr[ema9Arr.length - 1] ?? currentPrice;
  const ema21 = ema21Arr[ema21Arr.length - 1] ?? currentPrice;
  const ema50 = ema50Arr[ema50Arr.length - 1] ?? currentPrice;
  const rsi14 = calcRSI(cleanPrices, 14);
  const macd = calcMACD(cleanPrices);
  const bb = calcBollingerSeries(cleanPrices, Math.min(20, cleanPrices.length));
  const bbUpper = bb.upper[bb.upper.length - 1] ?? currentPrice;
  const bbLower = bb.lower[bb.lower.length - 1] ?? currentPrice;

  const mssBias: MarketBias =
    mss.structure === 'BULLISH_MSS'
      ? 'BULLISH'
      : mss.structure === 'BEARISH_MSS'
        ? 'BEARISH'
        : 'NEUTRAL';

  const concepts: IctConceptInsight[] = [
    {
      id: 'mss',
      conceptEn: 'Market Structure Shift (MSS / BOS)',
      conceptKm: 'ការផ្លាស់ប្តូររចនាសម្ព័ន្ធទីផ្សារ (MSS / BOS)',
      bias: mssBias,
      statusKm:
        mssBias === 'BULLISH'
          ? 'ឡើង (Bullish)'
          : mssBias === 'BEARISH'
            ? 'ចុះ (Bearish)'
            : 'ប្រមូលផ្តុំ (Range)',
      statusEn:
        mssBias === 'BULLISH'
          ? 'Bullish Break'
          : mssBias === 'BEARISH'
            ? 'Bearish Break'
            : 'Consolidation',
      detailKm: mss.labelKm,
      detailEn: mss.labelEn,
      keyLevelLabel: `High ${fmt(mss.swingHigh, decimals)} / Low ${fmt(mss.swingLow, decimals)}`,
      guideKm:
        'MSS កើតឡើងពេលតម្លៃបំបែក Swing High/Low ជាមួយទៀនបិទខ្លាំង។ Bullish MSS បង្ហាញថាអ្នកទិញកំពុងគ្រប់គ្រងទីផ្សារ; Bearish MSS បង្ហាញសម្ពាធលក់។',
      guideEn:
        'MSS confirms a directional shift when price closes beyond a prior swing high or low with displacement.',
    },
    {
      id: 'sweep',
      conceptEn: 'Liquidity Sweep (BSL / SSL)',
      conceptKm: 'ការកៀរសន្ទនីយភាព (Liquidity Sweep)',
      bias: sigToBias(sweep.sig),
      statusKm:
        sweep.sig === 'BUY'
          ? 'កៀរ SSL · ឡើង'
          : sweep.sig === 'SELL'
            ? 'កៀរ BSL · ចុះ'
            : 'មិនទាន់កៀរ',
      statusEn:
        sweep.sig === 'BUY'
          ? 'SSL Swept (Bullish)'
          : sweep.sig === 'SELL'
            ? 'BSL Swept (Bearish)'
            : 'No Sweep',
      detailKm: sweep.desc,
      detailEn:
        sweep.sig === 'BUY'
          ? 'Sell-side liquidity swept below prior low; rebound watch.'
          : sweep.sig === 'SELL'
            ? 'Buy-side liquidity swept above prior high; rejection watch.'
            : 'Waiting for stop hunt beyond swing high/low.',
      keyLevelLabel:
        sweep.sig === 'BUY'
          ? `SSL ${fmt(liq.eql ?? liq.pdl, decimals)}`
          : sweep.sig === 'SELL'
            ? `BSL ${fmt(liq.eqh ?? liq.pdh, decimals)}`
            : `PDH ${fmt(liq.pdh, decimals)} / PDL ${fmt(liq.pdl, decimals)}`,
      guideKm:
        'ស្ថាប័នធំៗតែងកៀរ Stop-Loss ខាងក្រោម Equal Lows (SSL) មុនរុញឡើង ឬខាងលើ Equal Highs (BSL) មុនរុញចុះ។',
      guideEn:
        'Smart money often sweeps resting stops above equal highs (BSL) or below equal lows (SSL) before reversing.',
    },
    {
      id: 'fvg',
      conceptEn: 'Fair Value Gap (FVG)',
      conceptKm: 'គម្លាតតម្លៃយុត្តិធម៌ (FVG — BISI/SIBI)',
      bias: sigToBias(fvg.sig),
      statusKm:
        fvg.sig === 'BUY'
          ? 'BISI (Bullish)'
          : fvg.sig === 'SELL'
            ? 'SIBI (Bearish)'
            : 'គ្មាន FVG ថ្មី',
      statusEn:
        fvg.sig === 'BUY'
          ? 'Bullish BISI'
          : fvg.sig === 'SELL'
            ? 'Bearish SIBI'
            : 'No Active FVG',
      detailKm: fvg.desc,
      detailEn:
        fvg.sig === 'BUY'
          ? 'Bullish imbalance detected; watch 50% CE retracement.'
          : fvg.sig === 'SELL'
            ? 'Bearish imbalance detected; watch 50% CE fill.'
            : 'No unmitigated 3-candle imbalance nearby.',
      keyLevelLabel:
        fvg.fvgLow !== null && fvg.fvgHigh !== null
          ? `${fmt(fvg.fvgLow, decimals)} – ${fmt(fvg.fvgHigh, decimals)}`
          : '—',
      guideKm:
        'FVG ជាគម្លាត ៣ ទៀនជាប់គ្នា។ BISI ជាតំបន់ទ្រទ្រង់ទិញ (Bullish) និង SIBI ជាតំបន់ទប់លក់ (Bearish) ដោយប្រើចំណុចកណ្ដាល 50% (CE) ជាតំបន់ Entry។',
      guideEn:
        'Three-candle price imbalance. Traders look for price to retrace to the 50% Consequent Encroachment (CE) midpoint.',
    },
    {
      id: 'ob',
      conceptEn: 'Order Block (OB)',
      conceptKm: 'តំបន់ Order Block (OB)',
      bias: sigToBias(ob.sig),
      statusKm:
        ob.sig === 'BUY'
          ? 'Bullish OB'
          : ob.sig === 'SELL'
            ? 'Bearish OB'
            : 'រង់ចាំ OB',
      statusEn:
        ob.sig === 'BUY'
          ? 'Bullish OB'
          : ob.sig === 'SELL'
            ? 'Bearish OB'
            : 'Neutral OB',
      detailKm: ob.desc,
      detailEn:
        ob.sig === 'BUY'
          ? 'Last down-close candle before bullish displacement.'
          : ob.sig === 'SELL'
            ? 'Last up-close candle before bearish displacement.'
            : 'No fresh institutional order block identified.',
      keyLevelLabel:
        ob.meanThreshold !== null
          ? `OB ${fmt(ob.meanThreshold, decimals)} ${unitLabel}`
          : ob.obLow !== null && ob.obHigh !== null
            ? `${fmt(ob.obLow, decimals)} – ${fmt(ob.obHigh, decimals)}`
            : '—',
      guideKm:
        'Order Block ជាទៀនផ្ទុយចុងក្រោយមុនពេលទីផ្សារផ្លាស់ទីខ្លាំង (Displacement) ដែលបង្ហាញពីស្នាមដៃបញ្ជាទិញ/លក់របស់ធនាគារធំៗ។',
      guideEn:
        'The final opposing candle preceding an impulsive displacement move, acting as a high-probability reaction zone.',
    },
    {
      id: 'dealing_range',
      conceptEn: 'Premium / Discount & OTE',
      conceptKm: 'តំបន់ Discount / Premium & OTE',
      bias: sigToBias(range.sig),
      statusKm:
        range.zone === 'DISCOUNT'
          ? 'Discount (តំបន់ទិញ)'
          : range.zone === 'PREMIUM'
            ? 'Premium (តំបន់លក់)'
            : 'Equilibrium 50%',
      statusEn:
        range.zone === 'DISCOUNT'
          ? 'Discount Zone'
          : range.zone === 'PREMIUM'
            ? 'Premium Zone'
            : 'Equilibrium (50%)',
      detailKm: range.desc,
      detailEn: `EQ ${fmt(range.equilibrium, decimals)} · OTE [${fmt(range.oteLow, decimals)}–${fmt(range.oteHigh, decimals)}]`,
      keyLevelLabel: `EQ ${fmt(range.equilibrium, decimals)}`,
      guideKm:
        'យុទ្ធសាស្ត្រ ICT ណែនាំឱ្យរកឱកាសទិញនៅក្រោម 50% (Discount / OTE 61.8%–78.6%) និងរកឱកាសលក់នៅលើ 50% (Premium)។',
      guideEn:
        'Favor longs in Discount (<50% of dealing range) and shorts in Premium (>50%), refined with 61.8%–78.6% OTE.',
    },
    {
      id: 'liquidity_pools',
      conceptEn: 'PDH / PDL & Equal Levels',
      conceptKm: 'តំបន់ PDH / PDL & EQH / EQL',
      bias: liq.bias,
      statusKm:
        liq.bias === 'BULLISH'
          ? 'ទិសដៅលើ BSL'
          : liq.bias === 'BEARISH'
            ? 'ទិសដៅក្រោម SSL'
            : 'តុល្យភាព',
      statusEn:
        liq.bias === 'BULLISH'
          ? 'Targeting BSL'
          : liq.bias === 'BEARISH'
            ? 'Targeting SSL'
            : 'Balanced',
      detailKm: `PDH ${fmt(liq.pdh, decimals)} · PDL ${fmt(liq.pdl, decimals)}${liq.eqh ? ` · EQH ${fmt(liq.eqh, decimals)}` : ''}${liq.eql ? ` · EQL ${fmt(liq.eql, decimals)}` : ''}`,
      detailEn: `Previous High ${fmt(liq.pdh, decimals)} / Low ${fmt(liq.pdl, decimals)}`,
      keyLevelLabel: `PDH ${fmt(liq.pdh, decimals)} / PDL ${fmt(liq.pdl, decimals)}`,
      guideKm:
        'តម្លៃខ្ពស់/ទាបថ្ងៃមុន (PDH/PDL) និងកំពូល/បាតស្មើគ្នា (EQH/EQL) ជាគោលដៅទាញតម្លៃ (Draw on Liquidity)។',
      guideEn:
        'Previous Day High/Low and equal highs/lows act as primary magnets (Draw on Liquidity) for price delivery.',
    },
  ];

  // Technical indicator rows
  const emaBias: MarketBias =
    currentPrice > ema9 && ema9 >= ema21 && ema21 >= ema50
      ? 'BULLISH'
      : currentPrice < ema9 && ema9 <= ema21 && ema21 <= ema50
        ? 'BEARISH'
        : ema9 > ema21
          ? 'BULLISH'
          : ema9 < ema21
            ? 'BEARISH'
            : 'NEUTRAL';

  const rsiBias: MarketBias =
    rsi14 >= 55 && rsi14 < 72
      ? 'BULLISH'
      : rsi14 <= 45 && rsi14 > 28
        ? 'BEARISH'
        : rsi14 >= 72
          ? 'BEARISH'
          : rsi14 <= 28
            ? 'BULLISH'
            : 'NEUTRAL';

  const macdLine = macd.macd;
  const macdHist = macd.hist;
  const macdBias: MarketBias =
    macdHist > 0.0001 ? 'BULLISH' : macdHist < -0.0001 ? 'BEARISH' : 'NEUTRAL';

  const bbSpan = Math.max(0.0001, bbUpper - bbLower);
  const bbPosPct = ((currentPrice - bbLower) / bbSpan) * 100;
  const bbBias: MarketBias =
    bbPosPct <= 20 ? 'BULLISH' : bbPosPct >= 80 ? 'BEARISH' : 'NEUTRAL';

  const indicators: TechnicalIndicatorRow[] = [
    {
      id: 'ema_stack',
      name: 'EMA (9 / 21 / 50)',
      valueLabel: `${fmt(ema9, decimals)} / ${fmt(ema21, decimals)} / ${fmt(ema50, decimals)}`,
      bias: emaBias,
      signalKm:
        emaBias === 'BULLISH'
          ? 'ទិសដៅឡើង (Golden Stack)'
          : emaBias === 'BEARISH'
            ? 'ទិសដៅចុះ (Bearish Stack)'
            : 'ចម្រុះ / រង់ចាំ',
      signalEn:
        emaBias === 'BULLISH'
          ? 'Bullish Alignment'
          : emaBias === 'BEARISH'
            ? 'Bearish Alignment'
            : 'Mixed',
    },
    {
      id: 'rsi14',
      name: 'RSI (14)',
      valueLabel: rsi14.toFixed(1),
      bias: rsiBias,
      signalKm:
        rsi14 >= 72
          ? 'Overbought (ប្រយ័ត្នចុះ)'
          : rsi14 <= 28
            ? 'Oversold (ឱកាសងើប)'
            : rsi14 >= 55
              ? 'កម្លាំងទិញខ្លាំង'
              : rsi14 <= 45
                ? 'កម្លាំងលក់ខ្លាំង'
                : 'តុល្យភាព',
      signalEn:
        rsi14 >= 72
          ? 'Overbought'
          : rsi14 <= 28
            ? 'Oversold'
            : rsi14 >= 55
              ? 'Bullish Momentum'
              : rsi14 <= 45
                ? 'Bearish Momentum'
                : 'Neutral',
    },
    {
      id: 'macd',
      name: 'MACD (12, 26, 9)',
      valueLabel: `${macdLine >= 0 ? '+' : ''}${macdLine.toFixed(decimals > 2 ? 3 : 2)} / Hist ${macdHist >= 0 ? '+' : ''}${macdHist.toFixed(decimals > 2 ? 3 : 2)}`,
      bias: macdBias,
      signalKm:
        macdBias === 'BULLISH'
          ? 'កម្លាំងឡើង (Positive Histogram)'
          : macdBias === 'BEARISH'
            ? 'កម្លាំងចុះ (Negative Histogram)'
            : 'គ្មានទិសដៅច្បាស់',
      signalEn:
        macdBias === 'BULLISH'
          ? 'Bullish Crossover'
          : macdBias === 'BEARISH'
            ? 'Bearish Crossover'
            : 'Flat',
    },
    {
      id: 'bb',
      name: 'Bollinger Bands (20, 2)',
      valueLabel: `${fmt(bbLower, decimals)} – ${fmt(bbUpper, decimals)} (${Math.round(Math.max(0, Math.min(100, bbPosPct)))}%)`,
      bias: bbBias,
      signalKm:
        bbPosPct <= 20
          ? 'ប៉ះគែមក្រោម (រំពឹងងើប)'
          : bbPosPct >= 80
            ? 'ប៉ះគែមលើ (រំពឹងថយ)'
            : 'ក្នុងប្រឡោះធម្មតា',
      signalEn:
        bbPosPct <= 20
          ? 'Lower Band Support'
          : bbPosPct >= 80
            ? 'Upper Band Resistance'
            : 'Mid-Band',
    },
  ];

  const allBiases: MarketBias[] = [
    ...concepts.map((c) => c.bias),
    ...indicators.map((i) => i.bias),
  ];
  const bullishCount = allBiases.filter((b) => b === 'BULLISH').length;
  const bearishCount = allBiases.filter((b) => b === 'BEARISH').length;
  const neutralCount = allBiases.filter((b) => b === 'NEUTRAL').length;

  const overallBias: MarketBias =
    bullishCount >= bearishCount + 2
      ? 'BULLISH'
      : bearishCount >= bullishCount + 2
        ? 'BEARISH'
        : 'NEUTRAL';

  return {
    assetKey,
    assetTitleKm,
    assetTitleEn,
    unitLabel,
    decimals,
    hasData: true,
    currentPrice,
    overallBias,
    bullishCount,
    bearishCount,
    neutralCount,
    killzoneLabel: kz.label,
    killzoneActive: !kz.label.toLowerCase().includes('off'),
    dealingZone: range.zone,
    equilibrium: range.equilibrium,
    pdh: liq.pdh,
    pdl: liq.pdl,
    eqh: liq.eqh,
    eql: liq.eql,
    concepts,
    indicators,
  };
}
