import { useRef, useState } from 'react';
import { App, Button, Dropdown, Input, Select, Spin } from 'antd';
import { ArrowUpFromLine, MoreHorizontal, Puzzle, Search } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { PageHeader, WorkspacePage } from '@/components/layout/workspace-page';
import { AppModal } from '@/components/ui/product/app-modal';
import { captureUserScope, assertUserScope } from '@/lib/user-scope-guard';
import { enableHubSkill, listHubSkills, uninstallHubSkill, type HubSkill } from '@/services/api/skill-hub';
import { SkillImportPanel } from './skill-hub-import';
import { SkillFilesModal } from './skill-hub-files';
import './skill-hub.css';

export default function SkillsPage() {
    const { message } = App.useApp();
    const [scope] = useState(() => captureUserScope());
    const [search, setSearch] = useState('');
    const [filter, setFilter] = useState('all');
    const [detail, setDetail] = useState<HubSkill | null>(null);
    const [importing, setImporting] = useState<{ file: File; target?: HubSkill; selectionId: string } | null>(null);
    const fileInput = useRef<HTMLInputElement>(null);
    const importTarget = useRef<HubSkill | undefined>(undefined);
    const [importBusy, setImportBusy] = useState(false);
    const [removing, setRemoving] = useState<HubSkill | null>(null);
    const [pending, setPending] = useState('');
    const skills = useQuery({ queryKey: ['skill-hub', scope.userScope, scope.epoch], queryFn: ({ signal }) => listHubSkills(scope, signal) });
    const skillItems = Array.isArray(skills.data?.skills) ? skills.data.skills : [];
    const visible = skillItems.filter(skill =>
        (filter === 'all' || (filter === 'enabled' && skill.enabled) || (filter === 'disabled' && !skill.enabled) || (filter === 'builtin' && skill.builtin) || (filter === 'custom' && !skill.builtin)) &&
        `${skill.displayName} ${skill.name} ${skill.description}`.toLowerCase().includes(search.trim().toLowerCase()));
    const builtinSkills = visible.filter(skill => skill.builtin);
    const customSkills = visible.filter(skill => !skill.builtin);
    function chooseFile(target?: HubSkill) {
        importTarget.current = target;
        fileInput.current?.click();
    }
    async function toggle(skill: HubSkill) {
        setPending(skill.id);
        try { await enableHubSkill(skill.id, !skill.enabled, scope); assertUserScope(scope); await skills.refetch(); message.success(skill.enabled ? '已停用，下一轮对话生效' : '已启用，下一轮对话生效'); }
        catch (error) { message.error(error instanceof Error ? error.message : '设置失败'); }
        finally { setPending(''); }
    }
    async function remove() {
        if (!removing) return;
        setPending(removing.id);
        try { await uninstallHubSkill(removing.id, scope); assertUserScope(scope); setRemoving(null); if (detail?.id === removing.id) setDetail(null); await skills.refetch(); message.success('扩展技能已卸载'); }
        catch (error) { message.error(error instanceof Error ? error.message : '卸载失败'); }
        finally { setPending(''); }
    }
    function renderSkillRow(skill: HubSkill) {
        return <li key={skill.id} className="skill-hub-row">
            <button type="button" className="skill-hub-row-open" aria-label={`查看 ${skill.displayName}`} onClick={() => setDetail(skill)}>
                <span className="skill-hub-row-icon" aria-hidden="true"><Puzzle size={20} /></span>
                <span className="skill-hub-row-main">
                    <span className="skill-hub-row-name">{skill.displayName}</span>
                    <span className="skill-hub-row-description">{skill.description}</span>
                    {skill.problem ? <span className="skill-hub-row-problem">{skill.problem}</span> : null}
                </span>
                <span className="skill-hub-row-source">{skill.builtin ? '内置核心能力' : skill.sourceType === 'authored' ? '助手沉淀' : skill.sourceType === 'github' ? 'GitHub 扩展' : '外部扩展技能'}</span>
                <span className="skill-hub-row-version">{skill.version || '内置稳定版'}</span>
            </button>
            <div className="skill-hub-row-actions">
                <Button size="small" aria-label={`${skill.enabled ? '停用' : '启用'} ${skill.displayName}`} aria-pressed={skill.enabled} disabled={Boolean(pending) || Boolean(skill.problem)} loading={pending === skill.id} onClick={() => void toggle(skill)}>{skill.problem ? '不可用' : skill.enabled ? '已启用' : '已停用'}</Button>
                <Dropdown trigger={['click']} menu={{ items: [{ key: 'view', label: '查看能力说明与文件' }, ...(!skill.builtin ? [{ key: 'update', label: '从本地更新' }, { key: 'remove', label: '卸载扩展技能', danger: true }] : [])], onClick: ({ key }) => { if (key === 'view') setDetail(skill); if (key === 'update') chooseFile(skill); if (key === 'remove') setRemoving(skill); } }}>
                    <button type="button" className="product-icon-button" aria-label={`${skill.displayName} 的更多操作`} disabled={Boolean(pending) || importBusy}><MoreHorizontal size={18} /></button>
                </Dropdown>
            </div>
        </li>;
    }
    return <WorkspacePage className="studio-collection-page lib-tv-project-page skill-hub-page">
        <PageHeader title="核心能力与技能库" />
        <div className="collection-content">
            <div className="skill-hub-toolbar"><p>内置核心能力已完整覆盖素材分析、粗剪、导演编排、精剪包装与成片交付；你也随时可以导入自定义扩展技能。</p><Button type="primary" disabled={importBusy} icon={<ArrowUpFromLine size={16} />} onClick={() => chooseFile()}>导入扩展技能</Button></div>
            <input ref={fileInput} type="file" accept=".md,.markdown,.zip" hidden onChange={event => {
                const file = event.target.files?.[0];
                if (file) setImporting({ file, target: importTarget.current, selectionId: crypto.randomUUID() });
                event.target.value = '';
            }} />
            {importing ? <SkillImportPanel key={importing.selectionId} file={importing.file} scope={scope} target={importing.target}
                onBusyChange={setImportBusy}
                onChooseFile={() => chooseFile(importing.target)} onClose={() => setImporting(null)}
                onInstalled={() => { setImporting(null); void skills.refetch(); message.success('扩展技能已保存，下一轮对话生效'); }} /> : null}
            <div className="skill-hub-filters">
                <Input aria-label="搜索技能" placeholder="搜索内置能力或扩展技能" prefix={<Search size={16} />} value={search} onChange={event => setSearch(event.target.value)} allowClear />
                <Select aria-label="筛选技能" value={filter} onChange={setFilter} options={[{ value: 'all', label: '全部能力与技能' }, { value: 'builtin', label: '内置核心能力' }, { value: 'custom', label: '扩展技能库' }, { value: 'enabled', label: '已启用' }, { value: 'disabled', label: '已停用' }]} />
            </div>
            {skills.isPending ? <Spin /> : null}
            {skills.isError ? <p role="alert">{skills.error.message} <Button onClick={() => void skills.refetch()}>重试</Button></p> : null}
            {!skills.isPending && !skills.isError ? <>
                {filter !== 'custom' && builtinSkills.length > 0 ? <section className="skill-hub-section" aria-label="内置核心能力">
                    <div className="skill-hub-section-header">
                        <h3>内置核心能力</h3>
                        <span>工作台自带 · 支撑五步剪辑团队全流程交付</span>
                    </div>
                    <ul className="skill-hub-list" aria-label="内置核心能力列表">
                        {builtinSkills.map(renderSkillRow)}
                    </ul>
                </section> : null}
                {filter !== 'builtin' ? <section className="skill-hub-section" aria-label="扩展技能库">
                    <div className="skill-hub-section-header">
                        <h3>扩展技能库（新增 / 自定义）</h3>
                        <span>后期导入或由助手沉淀的专属技能会显示在这里</span>
                    </div>
                    {customSkills.length > 0 ? <ul className="skill-hub-list" aria-label="本地技能列表">
                        {customSkills.map(renderSkillRow)}
                    </ul> : <div className="skill-hub-empty-box">
                        <p>暂未添加外部扩展技能。上方 <strong>5 项内置核心能力</strong> 已经能够完整跑通视频分析、粗剪、精剪与导出交付；未来需要挂载新技能包时，点击右上角「导入扩展技能」即可在此处显示。</p>
                    </div>}
                </section> : null}
            </> : null}
        </div>
        {detail ? <SkillFilesModal key={detail.id} skill={detail} scope={scope} onClose={() => setDetail(null)} /> : null}
        <AppModal title="卸载扩展技能" open={Boolean(removing)} okText="卸载" cancelText="取消" okButtonProps={{ danger: true }} confirmLoading={Boolean(pending)} onOk={() => void remove()} onCancel={() => { if (!pending) setRemoving(null); }}>
            <p>卸载“{removing?.displayName}”后，Agent 将无法在新对话轮次加载它。正在执行的任务会继续使用原版本。</p>
        </AppModal>
    </WorkspacePage>;
}
