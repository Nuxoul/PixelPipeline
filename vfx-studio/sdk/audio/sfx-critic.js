/**
 * Deterministic Audio Quality Critic (`sfxCheck`, zero external deps).
 * Evaluates peak alignment vs visual telemetry, loudness/clipping safety,
 * stereo image balance, frequency health, and click-free tail fadeout.
 */
import { SR } from "./dsp_core.js";

function toDb(linear) {
  return 20 * Math.log10(Math.max(1e-6, linear));
}

export function auditRenderedAudio(L, R, { sr = SR, telemetry = [], fps = 24 } = {}) {
  const n = Math.min(L?.length || 0, R?.length || 0);
  if (n < 64) {
    return {
      ok: false,
      score: 0,
      grade: "F",
      metrics: { peakDb: -99, rmsDb: -99, clippingRatio: 0, peakAlignMs: null },
      issues: ["音频缓冲区过短或为空"],
      suggestions: ["确认资产时长与音轨合成未被全部旁路"]
    };
  }

  let peak = 0;
  let peakIdx = 0;
  let sumSq = 0;
  let sumL = 0;
  let sumR = 0;
  let dotLR = 0;
  let sumSqL = 0;
  let sumSqR = 0;
  let clipCount = 0;
  let zcCount = 0;
  let prevMono = 0;

  for (let i = 0; i < n; i++) {
    const l = L[i];
    const r = R[i];
    const m = 0.5 * (l + r);
    const absMax = Math.max(Math.abs(l), Math.abs(r));
    if (absMax > peak) {
      peak = absMax;
      peakIdx = i;
    }
    if (absMax >= 0.985) clipCount++;
    sumSq += 0.5 * (l * l + r * r);
    sumL += l;
    sumR += r;
    dotLR += l * r;
    sumSqL += l * l;
    sumSqR += r * r;
    if (i > 0 && ((m >= 0 && prevMono < 0) || (m < 0 && prevMono >= 0))) zcCount++;
    prevMono = m;
  }

  const rms = Math.sqrt(sumSq / n);
  const peakDb = +toDb(peak).toFixed(2);
  const rmsDb = +toDb(rms).toFixed(2);
  const dcOffset = Math.max(Math.abs(sumL / n), Math.abs(sumR / n));
  const clippingRatio = +(clipCount / n).toFixed(5);
  const corrDen = Math.sqrt(sumSqL * sumSqR);
  const stereoCorrelation = corrDen > 1e-8 ? +(dotLR / corrDen).toFixed(3) : 1;
  const zeroCrossHz = +((zcCount * 0.5) / (n / sr)).toFixed(1);

  // Tail safety check (last 12ms energy shouldn't pop above -28dB unless loop)
  const tailSamples = Math.min(n, Math.round(0.012 * sr));
  let tailPeak = 0;
  for (let i = n - tailSamples; i < n; i++) {
    tailPeak = Math.max(tailPeak, Math.abs(L[i]), Math.abs(R[i]));
  }
  const tailDb = +toDb(tailPeak).toFixed(2);

  // Visual impact peak alignment check
  let peakAlignMs = null;
  if (Array.isArray(telemetry) && telemetry.length) {
    let bestImp = -1;
    let bestFrame = 0;
    for (const t of telemetry) {
      const imp = (t.impact || 0) * 1.15 + (t.energy || 0) * 0.35;
      if (imp > bestImp) {
        bestImp = imp;
        bestFrame = t.frame ?? 0;
      }
    }
    if (bestImp > 0.15) {
      const visualPeakSec = bestFrame / Math.max(1, fps);
      const audioPeakSec = peakIdx / sr;
      peakAlignMs = +Math.abs((audioPeakSec - visualPeakSec) * 1000).toFixed(1);
    }
  }

  // Score calculation (0..100)
  let score = 100;
  const issues = [];
  const suggestions = [];

  if (rmsDb < -38 || peakDb < -18) {
    score -= 42;
    issues.push(`整体音量过弱 (RMS ${rmsDb} dBFS, Peak ${peakDb} dBFS)`);
    suggestions.push("检查主干激发帧是否为空或增益过低");
  } else if (rmsDb > -7) {
    score -= 18;
    issues.push(`响度过载拥挤 (RMS ${rmsDb} dBFS)`);
    suggestions.push("降低多轨叠加 gain 或缩短长延迟混响时间");
  }

  if (clippingRatio > 0.004) {
    score -= Math.min(35, Math.round(clippingRatio * 3500));
    issues.push(`存在硬削波失真 (${(clippingRatio * 100).toFixed(2)}%)`);
    suggestions.push("增大 duckRegion 避让或使用 masterLimit(0.93)");
  }

  if (dcOffset > 0.03) {
    score -= 12;
    issues.push(`检测到直流偏移 (${dcOffset.toFixed(3)})`);
    suggestions.push("对不对称波型增加 40Hz Highpass 滤波器");
  }

  if (stereoCorrelation < -0.25) {
    score -= 15;
    issues.push(`立体声反相明显 (corr=${stereoCorrelation})`);
    suggestions.push("收窄左右声道随机偏移避免单声道抵消");
  }

  if (zeroCrossHz < 120) {
    score -= 10;
    issues.push(`高频空气感偏暗 (平均过零频率 ${zeroCrossHz} Hz)`);
    suggestions.push("叠加 addTransientCrack 或高阶模态泛音恢复打击脆度");
  }

  if (tailDb > -14) {
    score -= 8;
    issues.push(`末尾未完全淡出 (${tailDb} dBFS)，连播可能有卡哒声`);
    suggestions.push("延长尾音衰减包络或给末尾 15ms 加淡出窗口");
  }

  if (peakAlignMs !== null && peakAlignMs > 95) {
    score -= Math.min(20, Math.round((peakAlignMs - 95) / 10));
    issues.push(`音画峰值错位 (${peakAlignMs} ms)`);
    suggestions.push("将主要 ChestKick / Crack 对齐到视觉 impact 峰值帧");
  }

  score = Math.max(0, Math.min(100, score));
  const grade = score >= 88 ? "A" : score >= 74 ? "B" : score >= 55 ? "C" : "F";

  return {
    ok: score >= 60 && clippingRatio <= 0.015,
    score,
    grade,
    metrics: {
      peakDb,
      rmsDb,
      clippingRatio,
      dcOffset: +dcOffset.toFixed(4),
      stereoCorrelation,
      zeroCrossHz,
      tailDb,
      peakAlignMs
    },
    issues,
    suggestions
  };
}
