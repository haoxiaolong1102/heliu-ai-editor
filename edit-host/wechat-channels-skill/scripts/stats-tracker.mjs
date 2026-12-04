// 统计追踪模块 — 计费 + 耗时
// 供各脚本导入，追踪 API 调用次数和耗时

const COST = {
  tikhub_search:      { price: 0.01, currency: 'USD', desc: '搜索博主' },
  tikhub_fetch_page:  { price: 0.01, currency: 'USD', desc: '拉取视频(每页)' },
  tikhub_fetch_detail:{ price: 0.01, currency: 'USD', desc: '获取视频详情(v2)' },
  tikhub_fetch_videos:{ price: 0.01, currency: 'USD', desc: '拉取博主视频列表(v2)' },
  tikhub_search_videos:{ price: 0.01, currency: 'USD', desc: '搜索视频号视频(v2)' },
  dashscope_upload:   { price: 0,    currency: 'CNY', desc: '上传文件(免费)' },
  dashscope_transcribe: { price: 0.00022, currency: 'CNY', desc: '语音转写(fun-asr)', unit: 'seconds', unitLabel: '秒' },
  dashscope_delete:   { price: 0,    currency: 'CNY', desc: '删除文件(免费)' },
};

export function createStats() {
  const steps = [];
  const apiCalls = {};
  let sessionStart = Date.now();

  return {
    // 记录一次 API 调用，可附带元数据（如音频时长秒数）
    count(callType, meta = {}) {
      if (!apiCalls[callType]) {
        apiCalls[callType] = { calls: 0, meta: {} };
      }
      apiCalls[callType].calls++;
      // 累加计量字段
      for (const [k, v] of Object.entries(meta)) {
        apiCalls[callType].meta[k] = (apiCalls[callType].meta[k] || 0) + v;
      }
    },

    // 开始计时某步骤，返回一个 stop 函数
    startTimer(label) {
      const start = Date.now();
      return () => {
        steps.push({ label, ms: Date.now() - start });
      };
    },

    // 生成统计报告
    report() {
      const totalMs = Date.now() - sessionStart;
      const lines = [];

      // 耗时
      lines.push('');
      lines.push('⏱️ 耗时统计');
      lines.push('─'.repeat(40));
      for (const s of steps) {
        const sec = (s.ms / 1000).toFixed(1);
        lines.push(`  ${s.label.padEnd(20)} ${sec.padStart(6)}s`);
      }
      const totalSec = (totalMs / 1000).toFixed(1);
      const totalMin = (totalMs / 60000).toFixed(1);
      lines.push(`  ${'总计'.padEnd(20)} ${totalSec.padStart(6)}s (${totalMin}m)`);

      // API 调用
      let totalCostCny = 0;
      lines.push('');
      lines.push('💰 计费统计');
      lines.push('─'.repeat(40));
      for (const [type, entry] of Object.entries(apiCalls)) {
        const info = COST[type] || { price: 0, currency: 'CNY', desc: type };
        const count = entry.calls;
        let subTotal;
        if (info.unit && entry.meta[info.unit]) {
          // 按用量计费（如转写按秒）
          const units = entry.meta[info.unit];
          subTotal = info.price * units;
        } else {
          subTotal = info.price * count;
        }
        if (info.currency === 'USD') {
          const cny = subTotal * 7.2;
          totalCostCny += cny;
          lines.push(`  ${info.desc.padEnd(20)} ${String(count).padStart(3)}次 × $${info.price.toFixed(2)} = $${subTotal.toFixed(2)} (≈¥${cny.toFixed(2)})`);
        } else {
          totalCostCny += subTotal;
          if (info.unit) {
            const units = entry.meta[info.unit] || 0;
            const unitLabel = info.unitLabel || info.unit;
            lines.push(`  ${info.desc.padEnd(20)} ${String(count).padStart(3)}次 / ${units.toFixed(0)}${unitLabel} × ¥${info.price.toFixed(5)}/${unitLabel} = ¥${subTotal.toFixed(2)}`);
          } else if (subTotal > 0) {
            lines.push(`  ${info.desc.padEnd(20)} ${String(count).padStart(3)}次 × ¥${info.price.toFixed(2)} = ¥${subTotal.toFixed(2)}`);
          } else {
            lines.push(`  ${info.desc.padEnd(20)} ${String(count).padStart(3)}次 (免费)`);
          }
        }
      }

      // 总计
      const totalCostUsd = totalCostCny / 7.2;
      lines.push('─'.repeat(40));
      if (totalCostCny > 0) {
        lines.push(`  💰 预估总费用: ¥${totalCostCny.toFixed(2)} (≈$${(totalCostCny / 7.2).toFixed(2)})`);
      } else {
        lines.push(`  💰 预估总费用: ¥0.00`);
      }

      lines.push('');
      return lines.join('\n');
    },
  };
}
