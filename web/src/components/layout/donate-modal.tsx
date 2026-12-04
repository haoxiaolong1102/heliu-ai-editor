import { Coffee, Heart, Sparkles, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { openExternalUrl } from "@/services/desktop-runtime";

export function DonateModal({ open, onClose }: { open: boolean; onClose: () => void }) {
    useEffect(() => {
        if (!open) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [open, onClose]);

    if (!open || typeof document === "undefined") return null;

    return createPortal(
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="heliu-donate-title"
            onClick={onClose}
            style={{
                position: "fixed",
                inset: 0,
                zIndex: 9999,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                background: "rgba(9, 11, 18, 0.72)",
                backdropFilter: "blur(8px)",
                padding: 20,
            }}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                style={{
                    width: "100%",
                    maxWidth: 380,
                    borderRadius: 24,
                    border: "1px solid rgba(255,255,255,0.12)",
                    background: "linear-gradient(180deg, #161b28 0%, #10141f 100%)",
                    boxShadow: "0 28px 70px rgba(0,0,0,0.55)",
                    padding: "24px 24px 20px",
                    color: "#f4f4f5",
                    position: "relative",
                }}
            >
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="关闭打赏窗口"
                    style={{
                        position: "absolute",
                        right: 16,
                        top: 16,
                        width: 30,
                        height: 30,
                        borderRadius: 999,
                        border: "1px solid rgba(255,255,255,0.12)",
                        background: "rgba(255,255,255,0.06)",
                        color: "#a1a1aa",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: "pointer",
                    }}
                >
                    <X size={15} />
                </button>

                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                    <span
                        style={{
                            width: 36,
                            height: 36,
                            borderRadius: 12,
                            background: "rgba(251, 191, 36, 0.14)",
                            color: "#fbbf24",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                        }}
                    >
                        <Heart size={18} />
                    </span>
                    <div>
                        <h3
                            id="heliu-donate-title"
                            style={{ margin: 0, fontSize: 17, fontWeight: 700, color: "#fff" }}
                        >
                            觉得好用？请作者喝杯咖啡
                        </h3>
                        <p style={{ margin: "2px 0 0", fontSize: 12, color: "#94a3b8" }}>
                            合流 AI 剪辑完全免费开源 · 不强制，随缘心意支持更新
                        </p>
                    </div>
                </div>

                <div
                    style={{
                        margin: "16px auto 14px",
                        padding: 12,
                        borderRadius: 18,
                        background: "#ffffff",
                        display: "flex",
                        justifyContent: "center",
                        boxShadow: "0 10px 28px rgba(0,0,0,0.28)",
                    }}
                >
                    <img
                        src="/donate-wechat.png"
                        alt="微信赞赏收款码"
                        style={{
                            width: "100%",
                            maxWidth: 268,
                            height: "auto",
                            borderRadius: 12,
                            display: "block",
                        }}
                    />
                </div>

                <div
                    style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        paddingTop: 4,
                        fontSize: 12,
                        color: "#94a3b8",
                    }}
                >
                    <span>微信扫一扫 · 随意打赏</span>
                    <button
                        type="button"
                        onClick={() => openExternalUrl("https://github.com/haoxiaolong1102/heliu-ai-editor")}
                        style={{
                            background: "none",
                            border: "none",
                            padding: 0,
                            color: "#a78bfa",
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: "pointer",
                            textDecoration: "underline",
                        }}
                    >
                        GitHub 开源主页 ↗
                    </button>
                </div>
            </div>
        </div>,
        document.body,
    );
}

export function DonateTrigger({
    collapsed = false,
    compact = false,
    className,
}: {
    collapsed?: boolean;
    compact?: boolean;
    className?: string;
}) {
    const [open, setOpen] = useState(false);

    return (
        <>
            {compact ? (
                <button
                    type="button"
                    onClick={() => setOpen(true)}
                    title="觉得合流好用？请作者喝杯咖啡（随意打赏，不强制）"
                    aria-label="随意打赏"
                    className={cn(
                        "inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-amber-400/25 bg-amber-400/10 px-2 text-[11px] font-medium text-amber-200 transition-colors hover:border-amber-400/45 hover:bg-amber-400/20 hover:text-amber-100",
                        className,
                    )}
                >
                    <Coffee className="size-3 shrink-0" strokeWidth={2} />
                    <span>打赏</span>
                </button>
            ) : collapsed ? (
                <button
                    type="button"
                    onClick={() => setOpen(true)}
                    title="好用？请作者喝杯咖啡（随意打赏）"
                    aria-label="随意打赏"
                    className={cn(
                        "flex size-9 items-center justify-center rounded-lg border border-amber-400/20 bg-amber-400/10 text-amber-300 transition-colors hover:border-amber-400/45 hover:bg-amber-400/20",
                        className,
                    )}
                >
                    <Coffee className="size-4" strokeWidth={1.8} />
                </button>
            ) : (
                <button
                    type="button"
                    onClick={() => setOpen(true)}
                    className={cn(
                        "mb-2 flex w-full items-center justify-between gap-2 rounded-xl border border-amber-400/20 bg-amber-400/[0.07] px-3 py-2 text-left text-xs font-medium text-amber-200/90 transition-all hover:border-amber-400/40 hover:bg-amber-400/[0.14] hover:text-amber-100",
                        className,
                    )}
                >
                    <span className="flex items-center gap-2 truncate">
                        <Coffee className="size-3.5 shrink-0 text-amber-300" strokeWidth={1.9} />
                        <span className="truncate">好用？请喝杯咖啡</span>
                    </span>
                    <span className="shrink-0 rounded-full bg-amber-400/15 px-1.5 py-0.5 text-[10px] text-amber-200">
                        随意打赏
                    </span>
                </button>
            )}

            <DonateModal open={open} onClose={() => setOpen(false)} />
        </>
    );
}

/**
 * 剪完一轮后右下角轻柔浮出的非强制打赏小卡片（带迷你二维码预览，随时可关、绝不打扰）。
 */
export function PostEditDonateToast({
    visible,
    onDismiss,
}: {
    visible: boolean;
    onDismiss: () => void;
}) {
    const [modalOpen, setModalOpen] = useState(false);

    if ((!visible && !modalOpen) || typeof document === "undefined") return null;

    return (
        <>
            {visible && !modalOpen
                ? createPortal(
                      <div
                          role="status"
                          style={{
                              position: "fixed",
                              right: 20,
                              bottom: 20,
                              zIndex: 9990,
                              width: 296,
                              borderRadius: 18,
                              border: "1px solid rgba(251, 191, 36, 0.25)",
                              background: "rgba(18, 22, 34, 0.94)",
                              backdropFilter: "blur(12px)",
                              boxShadow: "0 18px 46px rgba(0,0,0,0.45)",
                              padding: "14px 16px",
                              color: "#f4f4f5",
                              display: "flex",
                              alignItems: "center",
                              gap: 12,
                          }}
                      >
                          <button
                              type="button"
                              onClick={() => {
                                  onDismiss();
                                  setModalOpen(true);
                              }}
                              title="点击放大微信收款码"
                              style={{
                                  width: 60,
                                  height: 60,
                                  borderRadius: 10,
                                  background: "#fff",
                                  padding: 4,
                                  border: "none",
                                  cursor: "pointer",
                                  flexShrink: 0,
                                  overflow: "hidden",
                              }}
                          >
                              <img
                                  src="/donate-wechat.png"
                                  alt="微信打赏码"
                                  style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 6 }}
                              />
                          </button>

                          <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 13, fontWeight: 700, color: "#fef3c7" }}>
                                  <Sparkles size={13} color="#fbbf24" />
                                  <span>这轮剪完啦！觉得顺手吗？</span>
                              </div>
                              <div style={{ fontSize: 11.5, color: "#94a3b8", marginTop: 3, lineHeight: 1.4 }}>
                                  免费开源不强制，喜欢可点左图随缘请喝咖啡 ☕
                              </div>
                              <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8 }}>
                                  <button
                                      type="button"
                                      onClick={() => {
                                          onDismiss();
                                          setModalOpen(true);
                                      }}
                                      style={{
                                          border: "1px solid rgba(251, 191, 36, 0.35)",
                                          background: "rgba(251, 191, 36, 0.14)",
                                          color: "#fde68a",
                                          borderRadius: 999,
                                          padding: "3px 10px",
                                          fontSize: 11,
                                          fontWeight: 600,
                                          cursor: "pointer",
                                      }}
                                  >
                                      放大收款码
                                  </button>
                                  <button
                                      type="button"
                                      onClick={onDismiss}
                                      style={{
                                          border: "none",
                                          background: "none",
                                          color: "#71717a",
                                          fontSize: 11,
                                          cursor: "pointer",
                                          padding: 0,
                                      }}
                                  >
                                      下次再说
                                  </button>
                              </div>
                          </div>

                          <button
                              type="button"
                              onClick={onDismiss}
                              aria-label="关闭提示"
                              style={{
                                  position: "absolute",
                                  right: 10,
                                  top: 10,
                                  border: "none",
                                  background: "none",
                                  color: "#71717a",
                                  cursor: "pointer",
                                  padding: 2,
                              }}
                          >
                              <X size={13} />
                          </button>
                      </div>,
                      document.body,
                  )
                : null}
            <DonateModal open={modalOpen} onClose={() => setModalOpen(false)} />
        </>
    );
}
