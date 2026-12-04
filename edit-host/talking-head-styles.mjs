// Locally authored typography, motion and sound design. The title of each
// recipe describes its visual direction and the media comes from the edit.
const sans = '"PingFang SC","Noto Sans CJK SC",system-ui,sans-serif';
const editorial = 'Georgia,"Songti SC","Noto Serif CJK SC",serif';
const marker = '"Kaiti SC","KaiTi","Songti SC",serif';
const mono = '"SF Mono","Menlo","PingFang SC",monospace';

const rises = { from: { y: 24, opacity: 0 }, to: { y: 0, opacity: 1 }, ease: 'power2.out', duration: .34 };
const snaps = { from: { x: -34, opacity: 0, scale: 1.05 }, to: { x: 0, opacity: 1, scale: 1 }, ease: 'power4.out', duration: .25 };
const expands = { from: { scale: .76, opacity: 0 }, to: { scale: 1, opacity: 1 }, ease: 'back.out(1.7)', duration: .4 };
const unfurls = { from: { x: -45, opacity: 0 }, to: { x: 0, opacity: 1 }, ease: 'power3.out', duration: .48 };
const settles = { from: { rotation: -7, y: -10, opacity: 0 }, to: { rotation: -2, y: 0, opacity: 1 }, ease: 'back.out(1.7)', duration: .43 };
const defocus = { from: { opacity: .82, scale: 1.04 }, to: { opacity: 0, scale: 1 }, ease: 'sine.out', duration: .33 };
const sweep = { from: { opacity: .9, x: -320 }, to: { opacity: 0, x: 340 }, ease: 'power2.inOut', duration: .36 };
const strike = { from: { opacity: .77, x: 68 }, to: { opacity: 0, x: -68 }, ease: 'power3.out', duration: .25 };
const blank = { text: '#fff', backdrop: '#0c1221d9', family: sans };

export const talkingHeadStyles = new Map([
  ['talk-speech-cleanup', { title: '清理口误', captions: false }],
  ['talk-add-captions', { title: '添加字幕', caption: blank }],
  ['talk-long-video-to-shorts', {
    title: '长视频转短视频', caption: blank, emphasis: 'left:7%;top:10%;max-width:68%;color:#fff;background:#202c58eb;border-left:.2em solid #9bb3ff;padding:.14em .28em;font-weight:870',
    emphasisMotion: rises, family: sans, period: 12, transition: 'background:linear-gradient(90deg,transparent,#9bb3ff88,transparent)', transitionMotion: sweep, transitionTitle: '淡蓝划入', sound: 'sfx-swoosh-fast',
  }],
  ['talk-runway-rebel', {
    title: '时尚混排', caption: { text: '#fff8ec', backdrop: '#241927dc', family: sans, border: 'border-bottom:.14em solid #ffb9db' },
    emphasis: 'left:7%;top:9%;max-width:70%;color:#fff5ee;font-style:italic;font-weight:800;text-shadow:0 .04em .24em #33152c;background:#9d346197;padding:.1em .28em;border-bottom:.08em solid #ffc5e0;letter-spacing:-.04em',
    emphasisMotion: { ...snaps, from: { x: -32, opacity: 0, rotation: -4 }, to: { x: 0, opacity: 1, rotation: -2 } },
    family: editorial, period: 8, transition: 'background:linear-gradient(113deg,transparent 25%,#ff92ba70 48%,#fff0fbc2 51%,transparent 70%)', transitionMotion: sweep, transitionTitle: '粉色杂志划入', sound: 'sfx-shutter',
  }],
  ['talk-redline-tech', {
    title: '红黑硬核工业', caption: { text: '#fdf7f6', backdrop: '#1c1414e6', family: mono, border: 'border-left:.16em solid #f83d32' },
    emphasis: 'left:6%;top:8%;max-width:76%;color:#fff5ea;background:#191516ed;border-left:.14em solid #ff4835;border-top:2px solid #e34737;padding:.15em .3em;font-weight:900;letter-spacing:-.06em',
    emphasisMotion: snaps, family: sans, period: 7, transition: 'background:repeating-linear-gradient(0deg,#110407aa 0 7px,#f84726a0 7px 11px,transparent 11px 19px)', transitionMotion: strike, transitionTitle: '红线故障切入', sound: 'sfx-impact',
  }],
  ['talk-electric-impact-type', {
    title: '深蓝大字', caption: { text: '#e6f7ff', backdrop: '#072044eb', family: sans, border: 'border-bottom:.13em solid #55c2ff' },
    emphasis: 'right:8%;top:12%;max-width:76%;text-align:right;color:#e1f6ff;font-weight:950;letter-spacing:-.06em;text-shadow:.042em .05em 0 #1c4cfe,0 0 .25em #001955',
    emphasisMotion: expands, family: sans, period: 9, transition: 'background:radial-gradient(ellipse at center,#81caff9c,#183a84a5 55%,transparent 78%)', transitionMotion: defocus, transitionTitle: '电蓝冲击过渡', sound: 'sfx-impact',
  }],
  ['talk-highlight-moments', {
    title: '纸感荧光笔', caption: { text: '#30291c', backdrop: '#fff5d8f5', family: sans, border: 'box-shadow:0 .1em 0 #b8903b' },
    emphasis: 'left:7%;top:10%;max-width:70%;color:#31281a;background:linear-gradient(178deg,#ffe889 9%,#ffea62 59%,#f9db6e 91%);padding:.12em .33em;font-weight:820;border-radius:.04em .17em .06em .12em',
    emphasisMotion: unfurls, family: sans, period: 10, transition: 'background:linear-gradient(90deg,transparent 23%,#ffe881b8 50%,#fff4bf72 62%,transparent 80%)', transitionMotion: sweep, transitionTitle: '荧光笔划过', sound: 'sfx-swoosh-fast',
  }],
  ['talk-editorial-explainer', {
    title: '新闻编辑', caption: { text: '#101b2a', backdrop: '#f7f7f0f2', family: sans, border: 'border-left:.18em solid #cf2c35' },
    emphasis: 'left:7%;top:8%;max-width:70%;color:#202530;background:#f7f4e6f7;padding:.16em .3em;font-weight:800;border-top:.075em solid #a72730;border-bottom:1px solid #a72730',
    emphasisMotion: rises, family: editorial, period: 14, transition: 'background:linear-gradient(90deg,transparent 30%,#f3f2e5c7 49%,#9e2735a9 50%,#f3f2e599 53%,transparent 70%)', transitionMotion: sweep, transitionTitle: '新闻栏翻页', sound: 'sfx-shutter',
  }],
  ['talk-brainstorm-breeze', {
    title: '手绘图解', caption: { text: '#153f37', backdrop: '#e5f4dfed', family: sans, border: 'border-bottom:.1em dashed #52a77d' },
    emphasis: 'left:8%;top:12%;max-width:70%;color:#234b3e;background:#eef4caf5;padding:.18em .33em;font-weight:700;border:.048em dashed #378470;border-radius:.24em .33em .25em .4em',
    emphasisMotion: settles, family: marker, period: 11, transition: 'background:radial-gradient(ellipse at 20% 45%,#a5e6ad8c,#7ed3cb5c 38%,transparent 68%)', transitionMotion: defocus, transitionTitle: '薄荷涂写过渡', sound: 'sfx-pop',
  }],
  ['talk-red-pen-rewind', {
    title: '档案涂写', caption: { text: '#3a241c', backdrop: '#f9edd9f0', family: editorial, border: 'border-bottom:.1em solid #b43b32' },
    emphasis: 'right:8%;top:10%;max-width:69%;color:#a52725;background:#fbedd5e9;padding:.14em .29em;font-weight:800;border-bottom:.075em double #a52725;box-shadow:.045em .067em 0 #8e2f29',
    emphasisMotion: settles, family: marker, period: 11, transition: 'background:linear-gradient(163deg,transparent 35%,#bd30269d 47%,#f4c6a576 55%,transparent 70%)', transitionMotion: strike, transitionTitle: '红笔划像', sound: 'sfx-typing',
  }],
  ['talk-orange-unfiltered', {
    title: '橙色大字', caption: { text: '#fff3db', backdrop: '#311607e8', family: sans, border: 'border-bottom:.16em solid #ff7b28' },
    emphasis: 'left:6%;top:8%;max-width:84%;color:#ff8835;font-weight:950;letter-spacing:-.07em;text-shadow:.035em .041em 0 #21130e,0 .04em .3em #352317;background:#29170ad0;padding:.06em .23em',
    emphasisMotion: expands, family: sans, period: 7, transition: 'background:radial-gradient(ellipse at 38% 54%,#ff9546b9,#df4e2d69 44%,transparent 78%)', transitionMotion: defocus, transitionTitle: '暖光漏入', sound: 'sfx-pop',
  }],
  ['talk-handpaint', {
    title: '手绘口播包装', caption: { text: '#fff6df', backdrop: '#323f3ae6', family: marker, border: 'border-bottom:.13em solid #e1bd84' },
    emphasis: 'right:8%;top:10%;max-width:70%;color:#322e27;background:#f5e5bfed;padding:.16em .34em;font-weight:720;border:.036em solid #c4a574;border-radius:.18em .27em .18em .32em;box-shadow:.05em .06em 0 #43584e',
    emphasisMotion: { ...settles, to: { rotation: 1, y: 0, opacity: 1 } },
    family: marker, period: 13, transition: 'background:radial-gradient(ellipse at 62% 38%,#e6c79da2,#99c1a55d 43%,transparent 74%)', transitionMotion: defocus, transitionTitle: '水粉暖光淡入', sound: 'sfx-ding',
  }],
]);
