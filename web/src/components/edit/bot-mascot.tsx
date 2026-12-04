import type { CSSProperties } from 'react';

export type BotMascotId =
    | 'editorial-director'
    | 'clean-filler'
    | 'viral-clone'
    | 'long-to-short'
    | 'add-captions'
    | 'video-translate'
    | 'short-film'
    | 'music-bot'
    | 'pro-coder-vfx'
    | 'fredtalk-bot'
    | 'eva-bot'
    | 'renoise-bot'
    | 'seedance-video'
    | 'ai-image-gen'
    | 'wechat-channels';

type MascotPalette = {
    body: string;
    cheek: string;
    gear: string;
    gearDark: string;
    eye: string;
};

const MONO_PALETTE: MascotPalette = {
    body: '#F4F4F5',
    cheek: '#A1A1AA',
    gear: '#09090B',
    gearDark: '#18181B',
    eye: '#09090B',
};

export const BOT_PALETTES: Record<BotMascotId, MascotPalette> = {
    'editorial-director': MONO_PALETTE,
    'clean-filler': MONO_PALETTE,
    'viral-clone': MONO_PALETTE,
    'long-to-short': MONO_PALETTE,
    'add-captions': MONO_PALETTE,
    'video-translate': MONO_PALETTE,
    'short-film': MONO_PALETTE,
    'music-bot': MONO_PALETTE,
    'pro-coder-vfx': MONO_PALETTE,
    'fredtalk-bot': MONO_PALETTE,
    'eva-bot': MONO_PALETTE,
    'renoise-bot': MONO_PALETTE,
    'seedance-video': MONO_PALETTE,
    'ai-image-gen': MONO_PALETTE,
    'wechat-channels': MONO_PALETTE,
};

/**
 * Cute rounded monochrome 3D matte-vinyl mascot avatars.
 * Served locally from /bots/<id>.jpg (~14KB each, retina-crisp, zero robot/flat geometry).
 */
export function BotMascot({
    id,
    size = 64,
    className,
    style,
}: {
    id: BotMascotId;
    size?: number;
    className?: string;
    style?: CSSProperties;
}) {
    return (
        <img
            src={`/bots/${id}.jpg`}
            alt=""
            width={size}
            height={size}
            loading="eager"
            decoding="async"
            draggable={false}
            className={className ? `bot-mascot-img ${className}` : 'bot-mascot-img'}
            style={{
                width: size,
                height: size,
                objectFit: 'cover',
                display: 'block',
                flexShrink: 0,
                borderRadius: Math.round(size * 0.24),
                ...style,
            }}
            aria-hidden="true"
        />
    );
}
