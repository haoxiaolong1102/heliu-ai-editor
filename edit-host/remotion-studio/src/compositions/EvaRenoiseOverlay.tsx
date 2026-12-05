import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

export interface OverlayMotionProps {
  preset?: string;
  text?: string;
  accent?: string;
  width?: number;
  height?: number;
  fps?: number;
  durationInFrames?: number;
}

const FONT_SANS = '"PingFang SC", "Source Han Sans CN", "Noto Sans CJK SC", -apple-system, BlinkMacSystemFont, sans-serif';
const FONT_SERIF = '"Songti SC", "Source Han Serif CN", "Noto Serif CJK SC", serif';

function formatRollingNumber(raw: string, progress: number): string {
  const m = raw.match(/^([^0-9.-]*)(-?[0-9]+(?:\.[0-9]+)?)(.*)$/);
  if (!m) return raw;
  const target = Number(m[2]);
  const dec = (m[2].split('.')[1] || '').length;
  return `${m[1]}${(target * progress).toFixed(dec)}${m[3]}`;
}

export const HeliuEvaRenoiseOverlay: React.FC<OverlayMotionProps> = (props) => {
  const frame = useCurrentFrame();
  const { fps, width, height, durationInFrames } = useVideoConfig();
  const isPortrait = height > width;
  const shortSide = Math.min(width, height);
  const px = (f: number) => Math.max(12, Math.round(shortSide * f));
  const preset = props.preset || 'eva-t01-keyword';
  const accent = /^#[0-9a-f]{3,8}$/i.test(String(props.accent || '')) ? String(props.accent) : '#d4ff2e';
  const lines = String(props.text || '').split('\n').map(s => s.trim()).filter(Boolean);
  const mainLine = lines[0] || '重点内容';
  const subLine = lines[1] || '';

  const exitFrames = Math.max(6, Math.min(Math.round(fps * 0.28), Math.round(durationInFrames * 0.22)));
  const exitP = interpolate(frame, [Math.max(1, durationInFrames - exitFrames), durationInFrames], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const outOpacity = 1 - exitP * exitP;
  const sp = (delaySec: number, damping = 15, stiffness = 195) =>
    spring({ frame: Math.max(0, frame - Math.round(delaySec * fps)), fps, config: { damping, stiffness, mass: 0.7 } });

  if (preset === 'eva-t01-keyword') {
    const s = sp(0, 13, 210);
    return (
      <AbsoluteFill style={{ background: 'transparent', fontFamily: FONT_SANS }}>
        <div style={{ position: 'absolute', left: '6%', top: isPortrait ? '8.5%' : '10%', maxWidth: isPortrait ? '86%' : '48%' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 14,
              padding: `${px(0.016)}px ${px(0.032)}px`,
              borderRadius: 14,
              background: '#d4ff2e',
              color: '#0b0b0d',
              fontSize: px(0.052),
              fontWeight: 900,
              lineHeight: 1.18,
              boxShadow: '0 16px 40px rgba(0,0,0,0.45)',
              opacity: Math.min(1, s * 2.3) * outOpacity,
              transform: `translate3d(0, ${((1 - s) * -18 - exitP * 14).toFixed(2)}px, 0) scale(${(0.76 + 0.24 * s - exitP * 0.06).toFixed(4)})`,
            }}
          >
            <span style={{ width: 14, height: 14, borderRadius: '50%', background: '#0b0b0d', flexShrink: 0 }} />
            <span>{mainLine}</span>
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  if (preset === 'eva-t13-chapter') {
    const s = sp(0, 17, 175);
    const barS = sp(0.04, 20, 160);
    return (
      <AbsoluteFill style={{ background: 'transparent', fontFamily: FONT_SANS }}>
        <div style={{ position: 'absolute', left: '6%', top: isPortrait ? '9%' : '11%', maxWidth: isPortrait ? '86%' : '48%' }}>
          <div
            style={{
              position: 'relative',
              overflow: 'hidden',
              padding: `${px(0.018)}px ${px(0.030)}px`,
              borderRadius: '0 16px 16px 0',
              background: 'linear-gradient(108deg, rgba(42,44,242,0.96) 0%, rgba(17,22,98,0.92) 100%)',
              color: '#f8fafc',
              fontSize: px(0.042),
              fontWeight: 800,
              letterSpacing: '0.03em',
              boxShadow: '0 18px 46px rgba(17,22,98,0.48)',
              opacity: Math.min(1, s * 2.2) * outOpacity,
              transform: `translate3d(${((1 - s) * -52 - exitP * 28).toFixed(2)}px, 0, 0)`,
            }}
          >
            <div
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                bottom: 0,
                width: 8,
                background: '#22e3ff',
                transformOrigin: 'top center',
                transform: `scaleY(${barS.toFixed(4)})`,
              }}
            />
            <div style={{ fontSize: px(0.020), color: '#22e3ff', letterSpacing: '0.14em', marginBottom: 4, fontWeight: 800 }}>
              CHAPTER
            </div>
            <div>{mainLine}</div>
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  if (preset === 'eva-t08-highlight') {
    const s = sp(0, 16, 175);
    const sweep = sp(0.18, 22, 140);
    return (
      <AbsoluteFill style={{ background: 'transparent', fontFamily: FONT_SANS }}>
        <div style={{ position: 'absolute', left: '6%', right: '6%', bottom: isPortrait ? '21%' : '18%', display: 'flex', justifyContent: 'center' }}>
          <div
            style={{
              position: 'relative',
              padding: `${px(0.018)}px ${px(0.032)}px`,
              borderRadius: 16,
              background: 'rgba(15,18,32,0.92)',
              border: '1.5px solid rgba(255,255,255,0.16)',
              color: '#f8fafc',
              fontSize: px(0.044),
              fontWeight: 800,
              boxShadow: '0 18px 44px rgba(0,0,0,0.45)',
              opacity: Math.min(1, s * 2.2) * outOpacity,
              transform: `translate3d(0, ${((1 - s) * 24 + exitP * 14).toFixed(2)}px, 0)`,
            }}
          >
            <div
              style={{
                position: 'absolute',
                left: 24,
                right: 24,
                bottom: 14,
                height: 14,
                borderRadius: 6,
                background: 'rgba(212,255,46,0.46)',
                transformOrigin: 'left center',
                transform: `scaleX(${sweep.toFixed(4)})`,
              }}
            />
            <span style={{ position: 'relative', zIndex: 2, padding: '0 6px' }}>{mainLine}</span>
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  if (preset === 'eva-t10-hud') {
    const s = sp(0, 15, 195);
    return (
      <AbsoluteFill style={{ background: 'transparent', fontFamily: FONT_SANS }}>
        <div style={{ position: 'absolute', left: '6%', top: isPortrait ? '9%' : '10%', maxWidth: isPortrait ? '86%' : '48%' }}>
          <div
            style={{
              padding: `${px(0.018)}px ${px(0.028)}px`,
              background: 'rgba(7,25,39,0.92)',
              border: '1.5px solid #22e3ff',
              borderRadius: 10,
              color: '#22e3ff',
              fontSize: px(0.038),
              fontWeight: 800,
              letterSpacing: '0.06em',
              boxShadow: '0 0 32px rgba(34,227,255,0.28)',
              opacity: Math.min(1, s * 2.3) * outOpacity,
              transform: `scale(${(0.84 + 0.16 * s - exitP * 0.05).toFixed(4)})`,
            }}
          >
            <div style={{ fontSize: px(0.018), opacity: 0.78, marginBottom: 4 }}>SYS // REMOTION HUD</div>
            <div>{mainLine}</div>
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  if (preset === 'eva-t15-learning' || preset === 'eva-t23-steps') {
    const s = sp(0, 12, 200);
    const bgHex = preset === 'eva-t15-learning' ? '#ffdf80' : '#ffafce';
    return (
      <AbsoluteFill style={{ background: 'transparent', fontFamily: FONT_SANS }}>
        <div style={{ position: 'absolute', left: '6%', top: isPortrait ? '10%' : '11%', maxWidth: isPortrait ? '86%' : '48%' }}>
          <div
            style={{
              padding: `${px(0.022)}px ${px(0.030)}px`,
              borderRadius: 20,
              background: bgHex,
              color: '#151320',
              border: '3px solid #151320',
              boxShadow: '10px 10px 0 #151320',
              fontSize: px(0.044),
              fontWeight: 900,
              lineHeight: 1.25,
              opacity: Math.min(1, s * 2.3) * outOpacity,
              transform: `translate3d(0, ${((1 - s) * -20 - exitP * 14).toFixed(2)}px, 0) scale(${(0.76 + 0.24 * s).toFixed(4)})`,
            }}
          >
            {mainLine}
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  if (preset === 'rn-lower-third') {
    const s = sp(0, 17, 170);
    const barS = sp(0.05, 18, 165);
    const t1 = sp(0.10, 18, 165);
    const t2 = sp(0.18, 18, 165);
    return (
      <AbsoluteFill style={{ background: 'transparent', fontFamily: FONT_SANS }}>
        <div style={{ position: 'absolute', left: '6%', bottom: isPortrait ? '19%' : '14%', maxWidth: isPortrait ? '86%' : '54%' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'stretch',
              gap: 18,
              padding: '18px 28px 18px 18px',
              borderRadius: 18,
              background: 'linear-gradient(135deg, rgba(14,18,28,0.93), rgba(10,13,22,0.88))',
              border: '1.5px solid rgba(255,255,255,0.16)',
              boxShadow: '0 20px 48px rgba(0,0,0,0.48)',
              opacity: Math.min(1, s * 2.2) * outOpacity,
              transform: `translate3d(${((1 - s) * -44 - exitP * 24).toFixed(2)}px, 0, 0)`,
            }}
          >
            <div style={{ width: 8, borderRadius: 8, background: accent, transformOrigin: 'top center', transform: `scaleY(${barS.toFixed(4)})` }} />
            <div>
              <div style={{ fontSize: px(0.042), fontWeight: 800, color: '#ffffff', lineHeight: 1.2, opacity: Math.min(1, t1 * 2), transform: `translate3d(0, ${((1 - t1) * 14).toFixed(2)}px, 0)` }}>
                {mainLine}
              </div>
              {subLine ? (
                <div style={{ fontSize: px(0.024), color: 'rgba(226,232,240,0.84)', marginTop: 4, fontWeight: 500, opacity: Math.min(1, t2 * 2), transform: `translate3d(0, ${((1 - t2) * 12).toFixed(2)}px, 0)` }}>
                  {subLine}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  if (preset === 'rn-rolling-counter') {
    const s = sp(0, 15, 190);
    const p = interpolate(frame, [fps * 0.08, fps * 0.85], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
    const eased = 1 - Math.pow(1 - p, 3);
    return (
      <AbsoluteFill style={{ background: 'transparent', fontFamily: FONT_SANS }}>
        <div style={{ position: 'absolute', left: '6%', top: isPortrait ? '9%' : '11%', maxWidth: isPortrait ? '86%' : '48%' }}>
          <div
            style={{
              padding: '24px 34px',
              borderRadius: 24,
              background: 'rgba(12,16,26,0.92)',
              border: '1.5px solid rgba(255,255,255,0.18)',
              boxShadow: '0 24px 56px rgba(0,0,0,0.48)',
              opacity: Math.min(1, s * 2.2) * outOpacity,
              transform: `scale(${(0.84 + 0.16 * s - exitP * 0.05).toFixed(4)})`,
            }}
          >
            <div style={{ fontSize: px(0.088), fontWeight: 900, color: accent, lineHeight: 1.05, letterSpacing: '-0.03em' }}>
              {formatRollingNumber(mainLine, eased)}
            </div>
            {subLine ? <div style={{ fontSize: px(0.028), color: '#e2e8f0', marginTop: 6, fontWeight: 600 }}>{subLine}</div> : null}
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  if (preset === 'rn-step-progress') {
    const steps = String(props.text || '步骤一|步骤二|步骤三').split(/[|｜,，]/).map(s => s.trim()).filter(Boolean).slice(0, 5);
    const barS = sp(0, 16, 175);
    return (
      <AbsoluteFill style={{ background: 'transparent', fontFamily: FONT_SANS }}>
        <div style={{ position: 'absolute', left: '5%', right: '5%', top: isPortrait ? '8%' : '8%', display: 'flex', justifyContent: 'center' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '14px 20px',
              borderRadius: 999,
              background: 'rgba(12,16,26,0.92)',
              border: '1.5px solid rgba(255,255,255,0.18)',
              boxShadow: '0 20px 48px rgba(0,0,0,0.45)',
              opacity: Math.min(1, barS * 2.2) * outOpacity,
              transform: `translate3d(0, ${((1 - barS) * -22 - exitP * 16).toFixed(2)}px, 0)`,
            }}
          >
            {steps.map((stepText, idx) => {
              const itemS = sp(0.08 + idx * 0.08, 14, 195);
              return (
                <div
                  key={idx}
                  style={{
                    padding: '8px 18px',
                    borderRadius: 999,
                    fontSize: px(0.025),
                    fontWeight: 800,
                    background: idx === 0 ? accent : 'transparent',
                    color: idx === 0 ? '#0b0e16' : 'rgba(226,232,240,0.78)',
                    opacity: Math.min(1, itemS * 2.2),
                    transform: `scale(${(0.8 + 0.2 * itemS).toFixed(4)})`,
                  }}
                >
                  {stepText}
                </div>
              );
            })}
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  // eva-t21-quote, rn-kinetic-headline, rn-pointer-callout, editorial quote overlay
  const s = sp(0, 16, 175);
  return (
    <AbsoluteFill style={{ background: 'transparent', fontFamily: FONT_SANS }}>
      <div style={{ position: 'absolute', left: '6%', right: '6%', top: isPortrait ? '9%' : '11%', display: 'flex', justifyContent: 'flex-start' }}>
        <div
          style={{
            maxWidth: isPortrait ? '96%' : '58%',
            padding: `${px(0.022)}px ${px(0.030)}px`,
            borderRadius: 20,
            background: 'rgba(12,15,24,0.90)',
            borderLeft: `6px solid ${accent}`,
            borderTop: '1px solid rgba(255,255,255,0.14)',
            borderRight: '1px solid rgba(255,255,255,0.10)',
            borderBottom: '1px solid rgba(255,255,255,0.10)',
            boxShadow: '0 22px 54px rgba(0,0,0,0.46)',
            opacity: Math.min(1, s * 2.2) * outOpacity,
            transform: `translate3d(${((1 - s) * -42 - exitP * 24).toFixed(2)}px, 0, 0)`,
          }}
        >
          <div style={{ fontFamily: preset === 'eva-t21-quote' ? FONT_SERIF : FONT_SANS, fontSize: px(0.044), fontWeight: 800, color: '#f8fafc', lineHeight: 1.28 }}>
            {mainLine}
          </div>
          {subLine ? <div style={{ fontSize: px(0.024), color: 'rgba(226,232,240,0.78)', marginTop: 8 }}>{subLine}</div> : null}
        </div>
      </div>
    </AbsoluteFill>
  );
};
