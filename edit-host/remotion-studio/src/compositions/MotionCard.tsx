import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

export interface MotionCardProps {
  template?: string;
  title?: string;
  subtitle?: string;
  badge?: string;
  tag?: string;
  accent?: string;
  theme?: 'dark' | 'paper';
  transparentBackground?: boolean;
  cta?: string;
  footer?: string;
  items?: string[];
  leftTitle?: string;
  rightTitle?: string;
  leftValue?: string;
  rightValue?: string;
  leftItems?: string[];
  rightItems?: string[];
  statValue?: string;
  statLabel?: string;
  note?: string;
  width?: number;
  height?: number;
  fps?: number;
  durationInFrames?: number;
}

const FONT_SANS = '"PingFang SC", "Source Han Sans CN", "Noto Sans CJK SC", -apple-system, BlinkMacSystemFont, sans-serif';
const FONT_SERIF = '"Songti SC", "Source Han Serif CN", "Noto Serif CJK SC", serif';

function useExitFade(frame: number, durationInFrames: number, fps: number) {
  const exitFrames = Math.max(6, Math.min(Math.round(fps * 0.30), Math.round(durationInFrames * 0.2)));
  const exitStart = Math.max(1, durationInFrames - exitFrames);
  const exitProgress = interpolate(frame, [exitStart, durationInFrames], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  return { exitProgress, outOpacity: 1 - exitProgress * exitProgress };
}

function formatRollingStat(raw: string, progress: number): string {
  const m = raw.match(/^([^0-9.-]*)(-?[0-9]+(?:\.[0-9]+)?)(.*)$/);
  if (!m) return raw;
  const target = Number(m[2]);
  const decimals = (m[2].split('.')[1] || '').length;
  return `${m[1]}${(target * progress).toFixed(decimals)}${m[3]}`;
}

export const HeliuMotionCard: React.FC<MotionCardProps> = (props) => {
  const frame = useCurrentFrame();
  const { fps, width, height, durationInFrames } = useVideoConfig();
  const isPortrait = height > width;
  const template = props.template || 'hero-stat';
  const accent = /^#[0-9a-f]{3,8}$/i.test(String(props.accent || '')) ? String(props.accent) : '#d4f075';
  const theme = props.theme === 'paper' ? 'paper' : 'dark';
  const overlayOnly = Boolean(props.transparentBackground) || template === 'hook-pill' || template === 'key-point';
  const { exitProgress, outOpacity } = useExitFade(frame, durationInFrames, fps);

  const fg = theme === 'paper' ? '#14171f' : '#f8fafc';
  const muted = theme === 'paper' ? 'rgba(20,23,31,0.62)' : 'rgba(226,232,240,0.74)';
  const cardBg = theme === 'paper'
    ? 'linear-gradient(160deg, rgba(255,255,255,0.97) 0%, rgba(252,251,248,0.92) 100%)'
    : 'linear-gradient(160deg, rgba(255,255,255,0.095) 0%, rgba(255,255,255,0.035) 100%)';
  const cardBorder = theme === 'paper' ? 'rgba(20,23,31,0.11)' : 'rgba(255,255,255,0.16)';

  const sp = (delaySec: number, damping = 16, stiffness = 175) =>
    spring({ frame: Math.max(0, frame - Math.round(delaySec * fps)), fps, config: { damping, stiffness, mass: 0.72 } });

  // Transparent Floating Pill (hook-pill / key-point) — sits in top face-safe zone over speaker!
  if (template === 'hook-pill' || template === 'key-point') {
    const tagNum = props.tag || (template === 'hook-pill' ? 'LIVE' : '01');
    const pillSpring = sp(0, 15, 190);
    const chipSpring = sp(0.06, 13, 210);
    const titleSpring = sp(0.11, 18, 165);
    const subSpring = sp(0.18, 18, 165);
    const floatY = frame > fps * 0.5 ? Math.sin((frame / fps - 0.5) * 2.2) * 2.5 : 0;
    const sheenX = interpolate(frame, [fps * 0.35, fps * 1.15], [-260, 1180], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
    const sheenOpacity = frame >= fps * 0.35 && frame <= fps * 1.15 ? 1 : 0;
    const pillY = (1 - pillSpring) * -36 + floatY - exitProgress * 26;
    const pillScale = 0.90 + 0.10 * pillSpring - exitProgress * 0.04;

    return (
      <AbsoluteFill
        style={{
          background: 'transparent',
          fontFamily: FONT_SANS,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'flex-start',
          paddingTop: isPortrait ? '7.2%' : '5.2%',
        }}
      >
        <div
          style={{
            position: 'relative',
            overflow: 'hidden',
            maxWidth: isPortrait ? '88%' : '72%',
            display: 'flex',
            alignItems: 'center',
            gap: 20,
            padding: '20px 30px',
            borderRadius: 26,
            background: 'linear-gradient(145deg, rgba(14,18,30,0.95) 0%, rgba(9,12,20,0.90) 100%)',
            border: '1.5px solid rgba(255,255,255,0.20)',
            boxShadow: '0 22px 54px rgba(0,0,0,0.48), inset 0 1px 0 rgba(255,255,255,0.16)',
            opacity: Math.min(1, pillSpring * 2.1) * outOpacity,
            transform: `translate3d(0, ${pillY.toFixed(2)}px, 0) scale(${pillScale.toFixed(4)})`,
          }}
        >
          <div
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              width: 120,
              pointerEvents: 'none',
              background: 'linear-gradient(105deg, transparent 0%, rgba(255,255,255,0.20) 50%, transparent 100%)',
              transform: `translateX(${sheenX.toFixed(1)}px)`,
              opacity: sheenOpacity,
            }}
          />
          <div
            style={{
              padding: '10px 18px',
              borderRadius: 16,
              flexShrink: 0,
              background: accent,
              color: '#0b0e16',
              fontSize: isPortrait ? 26 : 22,
              fontWeight: 900,
              letterSpacing: '0.04em',
              transform: `scale(${(0.70 + 0.30 * chipSpring).toFixed(4)})`,
              opacity: Math.min(1, chipSpring * 2.2),
            }}
          >
            {tagNum}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, textAlign: 'left' }}>
            <div
              style={{
                fontSize: isPortrait ? 36 : 30,
                fontWeight: 700,
                color: '#ffffff',
                lineHeight: 1.24,
                opacity: Math.min(1, titleSpring * 2.0),
                transform: `translate3d(0, ${((1 - titleSpring) * 18).toFixed(2)}px, 0)`,
              }}
            >
              {props.title || '核心亮点'}
            </div>
            {props.subtitle ? (
              <div
                style={{
                  fontSize: isPortrait ? 22 : 19,
                  fontWeight: 500,
                  color: 'rgba(226,232,240,0.80)',
                  lineHeight: 1.3,
                  opacity: Math.min(1, subSpring * 2.0),
                  transform: `translate3d(0, ${((1 - subSpring) * 14).toFixed(2)}px, 0)`,
                }}
              >
                {props.subtitle}
              </div>
            ) : null}
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  // Full-Screen Motion Cards (quote-editorial / feature-list / price-compare / hero-stat / chapter-outro)
  const cardSpring = sp(0, 18, 150);
  const barSpring = sp(0.05, 22, 130);
  const kickerSpring = sp(0.08, 14, 195);
  const h1Spring = sp(0.15, 18, 155);
  const subSpring = sp(0.23, 18, 155);

  const bgGradient = overlayOnly
    ? 'transparent'
    : theme === 'paper'
      ? 'radial-gradient(circle at 18% 12%, #ffffff 0%, #f1efe9 65%, #e7e3d8 100%)'
      : 'radial-gradient(circle at 18% 12%, #242d49 0%, #101422 52%, #090b12 100%)';

  const orbX = Math.sin((frame / fps) * 0.9) * 32;
  const orbY = Math.cos((frame / fps) * 0.7) * 24;
  const cardY = (1 - cardSpring) * 36 - exitProgress * 20;
  const cardScale = 0.955 + 0.045 * cardSpring - exitProgress * 0.025;

  const badgeEl = (
    <div
      style={{
        display: 'inline-block',
        padding: '8px 18px',
        borderRadius: 999,
        background: 'rgba(212,240,117,0.14)',
        border: `1px solid ${accent}`,
        color: accent,
        fontSize: isPortrait ? 24 : 20,
        fontWeight: 700,
        letterSpacing: '0.08em',
        marginBottom: 24,
        opacity: Math.min(1, kickerSpring * 2.2),
        transform: `scale(${(0.76 + 0.24 * kickerSpring).toFixed(4)})`,
      }}
    >
      {props.badge || '要点拆解'}
    </div>
  );

  let cardContent: React.ReactNode = null;
  let extraWrapStyle: React.CSSProperties = {};

  if (template === 'chapter-outro') {
    const ctaSpring = sp(0.32, 13, 190);
    const footSpring = sp(0.42, 18, 150);
    extraWrapStyle = { textAlign: 'center', padding: isPortrait ? '76px 52px' : '64px 72px' };
    cardContent = (
      <>
        {badgeEl}
        <h1
          style={{
            margin: '0 0 22px',
            fontSize: isPortrait ? 62 : 56,
            fontWeight: 900,
            lineHeight: 1.22,
            letterSpacing: '-0.025em',
            opacity: Math.min(1, h1Spring * 2),
            transform: `translate3d(0, ${((1 - h1Spring) * 28).toFixed(2)}px, 0)`,
          }}
        >
          {props.title || '合流 AI 剪辑工作台'}
        </h1>
        {props.subtitle ? (
          <p
            style={{
              margin: '0 auto 38px',
              maxWidth: '92%',
              fontSize: isPortrait ? 28 : 24,
              color: muted,
              lineHeight: 1.5,
              opacity: Math.min(1, subSpring * 2),
              transform: `translate3d(0, ${((1 - subSpring) * 22).toFixed(2)}px, 0)`,
            }}
          >
            {props.subtitle}
          </p>
        ) : null}
        <div
          style={{
            display: 'inline-block',
            padding: '20px 40px',
            borderRadius: 999,
            background: accent,
            color: '#0b0e16',
            fontSize: isPortrait ? 30 : 26,
            fontWeight: 900,
            boxShadow: '0 18px 40px rgba(0,0,0,0.34)',
            marginBottom: 34,
            opacity: Math.min(1, ctaSpring * 2.2),
            transform: `scale(${(0.76 + 0.24 * ctaSpring).toFixed(4)})`,
          }}
        >
          {props.cta || '点赞 · 收藏 · 评论区留下你的想法'}
        </div>
        <div
          style={{
            fontSize: isPortrait ? 22 : 18,
            color: muted,
            letterSpacing: '0.08em',
            fontWeight: 600,
            opacity: Math.min(1, footSpring * 2),
          }}
        >
          {props.footer || '合流 AI 剪辑工作台'}
        </div>
      </>
    );
  } else if (template === 'feature-list') {
    const items = (Array.isArray(props.items) && props.items.length ? props.items : ['核心优势一', '核心优势二', '核心优势三']).slice(0, 5);
    cardContent = (
      <>
        {badgeEl}
        <h1
          style={{
            margin: '0 0 16px',
            fontSize: isPortrait ? 54 : 50,
            fontWeight: 800,
            lineHeight: 1.2,
            letterSpacing: '-0.02em',
            opacity: Math.min(1, h1Spring * 2),
            transform: `translate3d(0, ${((1 - h1Spring) * 26).toFixed(2)}px, 0)`,
          }}
        >
          {props.title || '核心亮点'}
        </h1>
        {props.subtitle ? (
          <p style={{ margin: '0 0 28px', fontSize: isPortrait ? 28 : 24, color: muted, lineHeight: 1.5, opacity: Math.min(1, subSpring * 2) }}>
            {props.subtitle}
          </p>
        ) : null}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18, marginTop: 16 }}>
          {items.map((it, idx) => {
            const rowS = sp(0.24 + idx * 0.13, 16, 175);
            return (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 22,
                  padding: '24px 26px',
                  borderRadius: 18,
                  background: 'rgba(255,255,255,0.055)',
                  border: `1px solid ${cardBorder}`,
                  opacity: Math.min(1, rowS * 2.1),
                  transform: `translate3d(0, ${((1 - rowS) * 28).toFixed(2)}px, 0) scale(${(0.96 + 0.04 * rowS).toFixed(4)})`,
                }}
              >
                <div
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: 14,
                    flexShrink: 0,
                    background: accent,
                    color: '#101218',
                    fontSize: 26,
                    fontWeight: 900,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {String(idx + 1).padStart(2, '0')}
                </div>
                <div style={{ fontSize: isPortrait ? 32 : 28, fontWeight: 650, lineHeight: 1.35 }}>{it}</div>
              </div>
            );
          })}
        </div>
      </>
    );
  } else if (template === 'price-compare') {
    const leftItems = (Array.isArray(props.leftItems) && props.leftItems.length ? props.leftItems : ['按月持续订阅付费', '额度受限需升级']).slice(0, 5);
    const rightItems = (Array.isArray(props.rightItems) && props.rightItems.length ? props.rightItems : ['本机/开源长期可用', 'Remotion 动效自由定制']).slice(0, 5);
    const leftS = sp(0.26, 16, 170);
    const rightS = sp(0.38, 15, 180);
    cardContent = (
      <>
        {badgeEl}
        <h1 style={{ margin: '0 0 16px', fontSize: isPortrait ? 52 : 48, fontWeight: 800, lineHeight: 1.2, opacity: Math.min(1, h1Spring * 2) }}>
          {props.title || '方案对比'}
        </h1>
        {props.subtitle ? <p style={{ margin: '0 0 24px', fontSize: isPortrait ? 26 : 22, color: muted }}>{props.subtitle}</p> : null}
        <div style={{ display: 'grid', gridTemplateColumns: isPortrait ? '1fr' : '1fr 1fr', gap: 22, marginTop: 12 }}>
          <div
            style={{
              padding: '30px 26px',
              borderRadius: 22,
              background: 'rgba(255,255,255,0.04)',
              border: `1.5px solid ${cardBorder}`,
              opacity: Math.min(1, leftS * 2),
              transform: `translate3d(0, ${((1 - leftS) * 28).toFixed(2)}px, 0)`,
            }}
          >
            <div style={{ fontSize: 18, color: muted, fontWeight: 600, marginBottom: 8 }}>对比前</div>
            <div style={{ fontSize: 30, fontWeight: 700, marginBottom: 12 }}>{props.leftTitle || '传统方案'}</div>
            <div style={{ fontSize: 46, fontWeight: 900, marginBottom: 16, color: '#fb7185' }}>{props.leftValue || '$30 / 月'}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 23 }}>
              {leftItems.map((it, i) => (
                <div key={i} style={{ display: 'flex', gap: 10 }}><span style={{ color: '#fb7185', fontWeight: 800 }}>✕</span><span>{it}</span></div>
              ))}
            </div>
          </div>
          <div
            style={{
              padding: '30px 26px',
              borderRadius: 22,
              background: 'rgba(212,240,117,0.08)',
              border: `1.5px solid ${accent}`,
              opacity: Math.min(1, rightS * 2),
              transform: `translate3d(0, ${((1 - rightS) * 28).toFixed(2)}px, 0)`,
            }}
          >
            <div style={{ fontSize: 18, color: accent, fontWeight: 700, marginBottom: 8 }}>推荐方案</div>
            <div style={{ fontSize: 30, fontWeight: 700, marginBottom: 12 }}>{props.rightTitle || '合流方案'}</div>
            <div style={{ fontSize: 46, fontWeight: 900, marginBottom: 16, color: accent }}>{props.rightValue || '¥0 开源'}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 23 }}>
              {rightItems.map((it, i) => (
                <div key={i} style={{ display: 'flex', gap: 10 }}><span style={{ color: accent, fontWeight: 800 }}>✓</span><span>{it}</span></div>
              ))}
            </div>
          </div>
        </div>
      </>
    );
  } else if (template === 'quote-editorial') {
    const ruleS = sp(0.14, 20, 140);
    extraWrapStyle = { fontFamily: FONT_SERIF, padding: '68px 56px' };
    cardContent = (
      <>
        <div style={{ fontFamily: FONT_SANS }}>{badgeEl}</div>
        <div style={{ width: 92, height: 5, background: accent, marginBottom: 28, transformOrigin: 'left center', transform: `scaleX(${ruleS.toFixed(4)})` }} />
        <h1
          style={{
            margin: '0 0 24px',
            fontSize: isPortrait ? 56 : 52,
            fontWeight: 700,
            lineHeight: 1.38,
            opacity: Math.min(1, h1Spring * 2),
            transform: `translate3d(0, ${((1 - h1Spring) * 28).toFixed(2)}px, 0)`,
          }}
        >
          “{props.title || '核心金句'}”
        </h1>
        {props.subtitle ? (
          <p style={{ margin: 0, fontSize: 26, fontFamily: FONT_SANS, color: muted, opacity: Math.min(1, subSpring * 2) }}>
            —— {props.subtitle}
          </p>
        ) : null}
      </>
    );
  } else {
    // hero-stat
    const rawStat = props.statValue || props.title || '100%';
    const countP = interpolate(frame, [fps * 0.14, fps * 0.92], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
    const easedCount = 1 - Math.pow(1 - countP, 3);
    const statS = sp(0.14, 15, 185);
    const ruleS = sp(0.24, 20, 145);
    extraWrapStyle = { textAlign: 'center', padding: isPortrait ? '72px 44px' : '64px 72px' };
    cardContent = (
      <>
        {badgeEl}
        <div
          style={{
            fontSize: isPortrait ? 120 : 114,
            fontWeight: 900,
            color: accent,
            lineHeight: 1.05,
            letterSpacing: '-0.04em',
            margin: '12px 0 24px',
            textShadow: '0 12px 40px rgba(212,240,117,0.22)',
            opacity: Math.min(1, statS * 2.2),
            transform: `scale(${(0.84 + 0.16 * statS).toFixed(4)})`,
          }}
        >
          {formatRollingStat(rawStat, easedCount)}
        </div>
        <div style={{ width: 120, height: 5, borderRadius: 99, background: accent, margin: '0 auto 28px', transform: `scaleX(${ruleS.toFixed(4)})` }} />
        <div
          style={{
            fontSize: isPortrait ? 42 : 38,
            fontWeight: 700,
            lineHeight: 1.3,
            marginBottom: 14,
            opacity: Math.min(1, subSpring * 2),
            transform: `translate3d(0, ${((1 - subSpring) * 20).toFixed(2)}px, 0)`,
          }}
        >
          {props.statLabel || props.subtitle || '核心数据结论'}
        </div>
        {props.note ? <p style={{ margin: 0, fontSize: 24, color: muted }}>{props.note}</p> : null}
      </>
    );
  }

  return (
    <AbsoluteFill
      style={{
        background: bgGradient,
        color: fg,
        fontFamily: FONT_SANS,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      {!overlayOnly ? (
        <>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              backgroundImage: `radial-gradient(${theme === 'paper' ? 'rgba(20,23,31,0.09)' : 'rgba(255,255,255,0.09)'} 1.6px, transparent 1.6px)`,
              backgroundSize: '38px 38px',
              opacity: 0.55,
            }}
          />
          <div
            style={{
              position: 'absolute',
              width: Math.round(width * 0.95),
              height: Math.round(width * 0.95),
              borderRadius: '50%',
              background: `radial-gradient(circle, ${accent}28 0%, ${accent}0e 36%, transparent 70%)`,
              top: '-14%',
              right: '-18%',
              transform: `translate3d(${orbX.toFixed(1)}px, ${orbY.toFixed(1)}px, 0)`,
            }}
          />
        </>
      ) : null}

      <div
        style={{
          position: 'relative',
          overflow: 'hidden',
          zIndex: 2,
          width: isPortrait ? '88%' : '82%',
          padding: isPortrait ? '60px 48px' : '56px 68px',
          borderRadius: 34,
          background: overlayOnly ? 'rgba(13,16,24,0.92)' : cardBg,
          border: `1.5px solid ${cardBorder}`,
          boxShadow: '0 36px 96px rgba(0,0,0,0.46), inset 0 1px 0 rgba(255,255,255,0.14)',
          opacity: Math.min(1, cardSpring * 2.2) * outOpacity,
          transform: `translate3d(0, ${cardY.toFixed(2)}px, 0) scale(${cardScale.toFixed(4)})`,
          ...extraWrapStyle,
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            height: 6,
            background: `linear-gradient(90deg, ${accent}, #a78bfa, #38bdf8)`,
            transformOrigin: 'left center',
            transform: `scaleX(${barSpring.toFixed(4)})`,
          }}
        />
        {cardContent}
      </div>
    </AbsoluteFill>
  );
};
