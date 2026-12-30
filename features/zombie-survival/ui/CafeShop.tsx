"use client";

import { useEffect, useRef, useState } from "react";
import { toPersianDigits } from "@/lib/format";
import type { GameManager } from "../engine/GameManager";
import { SHOP_CATEGORIES, SHOP_ITEMS } from "../engine/ShopConfig";
import type { ShopCategoryId } from "../engine/ShopConfig";
import { DENIED_FA, getItem } from "../engine/UpgradeSystem";
import type { Sfx } from "../audio/Sfx";

type Message = { ok: boolean; text: string };

// The Cafe shop between waves. It only DISPLAYS the catalogue (ShopConfig) and asks the manager to buy: every rule
// (price, stacking, refusing wasted purchases) lives in the game logic, so this component holds no gameplay maths.
export default function CafeShop({ manager, sfx }: { manager: GameManager; sfx: Sfx }) {
  const [category, setCategory] = useState<ShopCategoryId>("cold");
  const [message, setMessage] = useState<Message | null>(null);
  const [, setVersion] = useState(0); // bumped after a purchase so the wallet and buttons re-read the manager
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const say = (m: Message) => {
    setMessage(m);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(null), 3000);
  };

  const buy = (id: string) => {
    const result = manager.buy(id);
    if (result.ok) {
      sfx.purchase();
      say({ ok: true, text: `«${getItem(id)?.nameFa ?? ""}» خریداری شد.` });
    } else {
      sfx.denied();
      say({ ok: false, text: DENIED_FA[result.reason] });
    }
    setVersion((v) => v + 1);
  };

  const p = manager.player;
  const active = manager.purchased.map((id) => getItem(id)?.nameFa).filter(Boolean);
  const items = SHOP_ITEMS.filter((i) => i.category === category);

  return (
    <div className="za-shop">
      <div className="za-shop-head">
        <h3>فروشگاه کافه</h3>
        <div className="za-shop-wallet" aria-live="polite">
          <span>سکه: <b>{toPersianDigits(p.coins)}</b></span>
          <span>جان: <b>{toPersianDigits(Math.ceil(p.health))} / {toPersianDigits(p.maxHealth)}</b></span>
        </div>
      </div>

      <div className="za-tabs" role="tablist" aria-label="دسته‌بندی محصولات">
        {SHOP_CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={category === c.id}
            className={`za-tab${category === c.id ? " za-tab-active" : ""}`}
            onClick={() => setCategory(c.id)}
          >
            {c.nameFa}
          </button>
        ))}
      </div>

      <ul className="za-items">
        {items.map((item) => {
          const check = manager.checkPurchase(item.id);
          const owned = !check.ok && (check.reason === "owned" || check.reason === "revivalOwned");
          return (
            <li key={item.id} className={`za-item${owned ? " za-item-owned" : ""}`}>
              <div className="za-item-name">{item.nameFa}</div>
              <div className="za-item-desc">{item.descriptionFa}</div>
              <div className="za-item-foot">
                <span className="za-item-price">{toPersianDigits(item.price)} سکه</span>
                <button
                  type="button"
                  className="za-btn za-btn-small za-btn-primary"
                  onClick={() => buy(item.id)}
                  disabled={!check.ok}
                  aria-describedby={check.ok ? undefined : `za-why-${item.id}`}
                >
                  {owned ? "خریداری شد" : "خرید"}
                </button>
              </div>
              {!check.ok && !owned && (
                <div className="za-item-why" id={`za-why-${item.id}`}>{DENIED_FA[check.reason]}</div>
              )}
            </li>
          );
        })}
      </ul>

      <div className={`za-shop-msg${message ? (message.ok ? " za-msg-ok" : " za-msg-bad") : ""}`} role="status" aria-live="polite">
        {message?.text ?? "\u00A0"}
      </div>

      {active.length > 0 && (
        <p className="za-shop-active">اثرهای فعال برای موج بعد: {active.join("، ")}</p>
      )}
      <p className="za-shop-rule">هر محصول را در هر بار مراجعه یک بار می‌توانید بخرید؛ اثرها فقط برای موج بعد هستند. اثر چند محصول با هم جمع می‌شود ولی از سقف مجاز بیشتر نمی‌شود.</p>
    </div>
  );
}
