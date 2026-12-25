"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { fetchAccountDetails, fetchCart, fetchSession } from "../../lib/apiClient";
import { signInHref } from "../../lib/signInReturnPath";
import { hydrateCheckoutFromAccount, readCheckoutState, updateCheckoutState } from "./checkoutState";

export function useCheckoutData() {
  const router = useRouter();
  const [data, setData] = useState({ user: null, items: [], subtotal: 0, discount: 0, couponCode: "", loading: true, error: "" });

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const session = await fetchSession();
        if (!active) return;
        const user = session?.user;
        if (!user) {
          router.replace(signInHref(window.location.pathname));
          return;
        }
        const [cart, accountDetails] = await Promise.all([fetchCart(), fetchAccountDetails().catch(() => null)]);
        if (!active) return;
        const checkout = hydrateCheckoutFromAccount(readCheckoutState(), user, accountDetails);
        updateCheckoutState({ information: checkout.information, shipping: checkout.shipping });
        setData({
          user,
          items: cart.items || [],
          subtotal: Number(cart.subtotal) || 0,
          discount: Number(cart.discount) || 0,
          couponCode: cart.coupon?.code || "",
          loading: false,
          error: "",
        });
      } catch (error) {
        if (active) {
          setData({
            user: null,
            items: [],
            subtotal: 0,
            discount: 0,
            couponCode: "",
            loading: false,
            error: error.message || "Unable to load your cart.",
          });
        }
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [router]);

  return data;
}
