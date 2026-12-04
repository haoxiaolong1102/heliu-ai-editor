import { Button, Tooltip, Dropdown } from "antd";
import { ArrowUp, Square, X, Paperclip, ScanEye, Film, FileText, Music } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { CanvasResourceMentionTextarea } from "@/components/canvas/canvas-resource-mention-textarea";
import type { CanvasResourceReference } from "@/lib/canvas/canvas-resource-references";
import { CanvasAssistantModelPicker, type CodexEditModelChoice } from "./canvas-assistant-model-picker";
import { useAssistantSkillPicker } from './canvas-assistant-skill-picker';
import type { HubSkill } from '@/services/api/skill-hub';
import type { AssistantImage, AssistantMedia } from '@/services/api/agent-assistant';
import { ASSISTANT_FILE_ACCEPT } from '@/services/assistant-media';
import type { AssistantPermissionMode } from '@/services/api/creator';

const LINE_HEIGHT = 18;
const MIN_LINES = 1;
const MAX_LINES = 4;

type Props = {
    permissionMode?:AssistantPermissionMode;
    permissionBusy?:boolean;
    mediaBusy?:boolean;
    onPermissionModeChange?:(mode:AssistantPermissionMode)=>void;
    media?: AssistantMedia[];
    onRemoveMedia?: (id: string) => void;
    images?: AssistantImage[];
    onAddFiles?: (files: File[]) => void;
    onRemoveImage?: (id: string) => void;
    onCapturePreview?: () => void;
    onCaptureSelection?: () => void;
    imageBusy?: boolean;
    value: string;
    onChange: (value: string) => void;
    focusRequest?: number;
    editorialDiscussion?: boolean;
    creativePlanning?: boolean;
    onSend: () => void;
    onStop: () => void;
    streaming: boolean;
    canSupplement?: boolean;
    supplementCurrent?: boolean;
    disabled: boolean;
    disabledReason?: string;
    references: CanvasResourceReference[];
    includeAssetLibrary?: boolean;
    workspaceLabel?: string;
    referencesLabel?: string;
    selectedCount: number;
    selectionAttached: boolean;
    onDetachSelection: () => void;
    modelBusy?: boolean;
    codex?: CodexEditModelChoice;
    selectedSkill?: HubSkill | null;
    onSelectSkill?: (skill: HubSkill | null) => void;
    quickStartLabel?: string;
};

export function CanvasAssistantComposer({
    value,
    onChange,
    focusRequest,
    editorialDiscussion,
    creativePlanning,
    onSend,
    onStop,
    streaming,
    canSupplement = false,
    supplementCurrent = false,
    disabled,
    disabledReason,
    references,
    includeAssetLibrary = true,
    workspaceLabel = "当前画布",
    referencesLabel,
    selectedCount,
    selectionAttached,
    onDetachSelection,
    modelBusy,
    codex,
    selectedSkill = null,
    onSelectSkill = () => {},
    quickStartLabel,
    images = [], onAddFiles, onRemoveImage, onCapturePreview, onCaptureSelection, imageBusy = false,
    media = [], onRemoveMedia,
    permissionMode='ask',permissionBusy=false,mediaBusy=false,onPermissionModeChange,
}: Props) {
    const composerRef = useRef<HTMLElement>(null);
    const editorRef = useRef<HTMLTextAreaElement>(null);
    useEffect(() => {
        if (focusRequest) editorRef.current?.focus();
    }, [focusRequest]);
    const fileRef = useRef<HTMLInputElement>(null);
    const skillPicker = useAssistantSkillPicker({value,onChange,selected:selectedSkill,onSelect:onSelectSkill,disabled,streaming,composerRef,editorRef});
    const [contentHeight, setContentHeight] = useState(LINE_HEIGHT);
    const height = Math.min(MAX_LINES * LINE_HEIGHT, Math.max(MIN_LINES * LINE_HEIGHT, contentHeight));
    const hasDraft = Boolean(value.trim() || (!streaming && (images.length || media.length)));
    const quickStart = !hasDraft && !streaming && Boolean(quickStartLabel);
    const canSend = !disabled && !imageBusy && (streaming ? canSupplement : !modelBusy) && !skillPicker.blocked && Boolean(value.trim() || images.length || media.length || quickStart);
    const showStop = (streaming && !canSupplement) || ((streaming || mediaBusy) && !hasDraft);

    return (
        <footer ref={composerRef} className="canvas-assistant-composer" onKeyDownCapture={skillPicker.onKeyDownCapture}
            onPasteCapture={event => {
                const files = Array.from(event.clipboardData.files);
                if (files.length && onAddFiles) { event.preventDefault(); event.stopPropagation(); if (!disabled && !streaming && !modelBusy && !imageBusy) onAddFiles(files); }
            }} onDragOver={event => { if (onAddFiles && event.dataTransfer.types.includes('Files')) event.preventDefault(); }}
            onDropCapture={event => {
                if (!onAddFiles || !event.dataTransfer.types.includes('Files')) return;
                event.preventDefault(); event.stopPropagation();
                if (!disabled && !streaming && !modelBusy && !imageBusy) onAddFiles(Array.from(event.dataTransfer.files));
            }}>
            {skillPicker.menu}
            {onAddFiles ? <input ref={fileRef} hidden type="file" accept={ASSISTANT_FILE_ACCEPT} multiple onChange={event => { onAddFiles(Array.from(event.target.files || [])); event.target.value = ''; }} /> : null}
            {media.length ? <div className="canvas-assistant-media-files" aria-label="待发送文件">{media.map(file => <span className="canvas-assistant-chip" key={file.id} title={file.name}>
                {file.kind === 'video' ? <Film size={14} /> : file.kind === 'audio' ? <Music size={14} /> : <FileText size={14} />}<span>{file.name}</span>
                <button type="button" disabled={imageBusy || streaming} aria-label={`移除文件 ${file.name}`} onClick={() => onRemoveMedia?.(file.id)}><X size={12} /></button></span>)}</div> : null}
            {images.length ? <div className="canvas-assistant-images" aria-label="待发送图片">
                {images.map(image => <figure key={image.id}><img src={`data:${image.mimeType};base64,${image.data}`} alt={image.name} /><figcaption title={image.name}>{image.name}</figcaption>
                    <button type="button" aria-label={`移除图片 ${image.name}`} disabled={imageBusy || streaming} onClick={() => onRemoveImage?.(image.id)}><X size={12} /></button></figure>)}
            </div> : null}
            {skillPicker.chip || (selectionAttached && selectedCount > 0) ? (
                <div className="canvas-assistant-chips">
                    {skillPicker.chip}
                    {selectionAttached && selectedCount > 0 ? (
                        <span className="canvas-assistant-chip">
                            已选 {selectedCount} 个节点
                            <button type="button" aria-label="这条消息不带已选节点" onClick={onDetachSelection}>
                                <X className="size-3" />
                            </button>
                        </span>
                    ) : null}
                </div>
            ) : null}

            <div className="canvas-assistant-input" style={{ height: height + 6 }}>
                <CanvasResourceMentionTextarea
                    ref={editorRef}
                    value={value}
                    references={references}
                    onChange={onChange}
                    onSubmit={() => { if (canSend) onSend(); }}
                    includeAssetLibrary={includeAssetLibrary}
                    referencesLabel={referencesLabel}
                    containerClassName="h-full min-h-0"
                    className="thin-scrollbar h-full w-full resize-none overflow-y-auto border-none bg-transparent px-1.5 py-0.5 text-[12px] leading-[18px] !shadow-none !outline-none !ring-0 focus:!shadow-none focus:!outline-none focus:!ring-0 placeholder:text-[var(--muted-foreground)]"
                    onContentSizeChange={setContentHeight}
                    disabled={disabled}
                    placeholder={streaming ? (disabled ? '等待当前任务完成' : supplementCurrent ? '向当前阶段补充要求' : '消息将排队，也可点击引导加入当前任务')
                        : creativePlanning ? '想拍什么？也可以说哪个镜头拍不到' : editorialDiscussion ? '对此方案提问，或说明要改哪里' : quickStart ? '可以直接开始，也可以输入自己的剪辑要求' : '输入剪辑想法，@ 引用素材，/ 选择技能'}
                    aria-label="给助手的消息"
                />
            </div>

            {disabled && disabledReason ? <span className="canvas-assistant-meta">{disabledReason}</span> : null}
            {imageBusy ? <span className="canvas-assistant-meta" role="status">正在准备附件和画面…</span> : null}
            {media.some(file => file.kind !== 'text') ? <span className="canvas-assistant-meta">音视频已保存到资产库。助手按需抽帧或转写。</span> : null}
            {skillPicker.error}

            <div className="canvas-assistant-composer-footer">
                {onAddFiles ? <Tooltip title="添加图片、视频、音频或文字文件，也可拖入"><Button type="text" size="small" aria-label="添加附件" disabled={disabled || streaming || modelBusy || imageBusy} icon={<Paperclip size={13} />} onClick={() => fileRef.current?.click()} /></Tooltip> : null}
                {onCapturePreview ? <Tooltip title="将播放位置的画面交给助手"><Button type="text" size="small" aria-label="附上当前画面" disabled={disabled || streaming || modelBusy || imageBusy} icon={<ScanEye size={13} />} onClick={onCapturePreview} /></Tooltip> : null}
                {onCaptureSelection ? <Tooltip title="读取选中片段中间位置的工程画面"><Button type="text" size="small" aria-label="附上选中片段" disabled={disabled || streaming || modelBusy || imageBusy} icon={<Film size={13} />} onClick={onCaptureSelection} /></Tooltip> : null}
                {skillPicker.button}
                <CanvasAssistantModelPicker busy={disabled || streaming || Boolean(modelBusy)} codex={codex} />
                {onPermissionModeChange?<Dropdown trigger={['click']} menu={{selectedKeys:[permissionMode],items:[{key:'ask',label:'请求批准'},{key:'allow',label:'完全允许'}],onClick:({key})=>onPermissionModeChange(key as AssistantPermissionMode)}}><Tooltip title={permissionMode==='allow'?'允许助手直接使用已配置渠道生成图片、视频和配音':'生成图片、视频和配音前请求你批准'}><Button type="text" size="small" loading={permissionBusy} disabled={disabled || permissionBusy} aria-label="助手权限模式">{permissionMode==='allow'?'允许':'批准'}</Button></Tooltip></Dropdown>:null}
                {quickStart ? <Button className="canvas-assistant-quick-start" type="primary" size="small" disabled={!canSend} onClick={onSend}>{quickStartLabel}</Button> :
                <Tooltip title={showStop ? '停止当前任务' : streaming ? (supplementCurrent ? '补充到当前阶段' : '加入队列，当前轮结束后发送') : 'Enter 发送 · Shift + Enter 换行'} placement="topRight">
                    <Button className="canvas-assistant-send" shape="circle" type="primary" aria-label={showStop ? '停止' : streaming ? (supplementCurrent ? '补充要求' : '排队发送') : '发送'} disabled={showStop ? false : !canSend} icon={showStop ? <Square className="size-3" /> : <ArrowUp className="size-3" />} onClick={showStop ? onStop : onSend} />
                </Tooltip>}
            </div>
        </footer>
    );
}
