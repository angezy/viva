import { useState } from "react";
import DesktopWindowsOutlined from "@mui/icons-material/DesktopWindowsOutlined";
import SmartphoneOutlined from "@mui/icons-material/SmartphoneOutlined";
import Header from "@/app/components/Header";
import { DEFAULT_SITE_CHROME } from "@/app/lib/siteChrome";
import styles from "./pageEditor.module.css";

const groups = [
  {
    label: "Announcement",
    fields: {
      announcementShipping: "Shipping message",
      announcementSupport: "Support message",
      announcementSeparator: "Separator",
    },
  },
  {
    label: "Navigation",
    fields: {
      shopAllLabel: "Shop all",
      trendingLabel: "Trending",
      categoriesLabel: "Categories",
      categoryHeading: "Mobile categories heading",
      allProductsLabel: "All products menu link",
      blogLabel: "Journal",
      aboutLabel: "About menu",
      helpLabel: "Help",
      helpTooltip: "Help tooltip",
      helpCenterLabel: "Mobile help center",
      trackOrderLabel: "Track order",
      mobileTrackOrderLabel: "Mobile track order",
    },
    aboutLinks: true,
  },
  {
    label: "Search & account",
    fields: {
      searchPlaceholder: "Search placeholder",
      searchButtonLabel: "Search button",
      mobileSearchPlaceholder: "Mobile search placeholder",
      signInLabel: "Sign-in label",
      signInTooltip: "Sign-in tooltip",
      accountLabel: "Account label",
      accountTooltip: "Account tooltip",
      myAccountLabel: "My account menu link",
      ordersLabel: "Orders menu link",
      supportLabel: "Support menu link",
      signOutLabel: "Sign-out label",
    },
  },
  {
    label: "Cart",
    fields: {
      cartTooltip: "Cart tooltip",
      cartLabel: "Mobile cart label",
      yourCartLabel: "Cart title",
      cartReadyLabel: "Empty cart subtitle",
      closeCartLabel: "Close cart label",
      emptyCartLabel: "Empty cart message",
      startShoppingLabel: "Start shopping button",
      cartItemLabel: "Singular item label",
      cartItemsLabel: "Plural items label",
      quantityLabel: "Quantity label",
      quantitySeparator: "Quantity separator",
      subtotalLabel: "Subtotal label",
      viewCartLabel: "View cart button",
      checkoutLabel: "Checkout button",
    },
  },
];

export default function HeaderEditor({ chrome, onChange }) {
  const [mobile, setMobile] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState(0);
  const group = groups[selectedGroup];
  const header = { ...DEFAULT_SITE_CHROME.header, ...chrome.header };
  const aboutLinks = Array.isArray(header.aboutLinks) ? header.aboutLinks : DEFAULT_SITE_CHROME.header.aboutLinks;

  function updateAboutLink(index, field, value) {
    onChange("aboutLinks", aboutLinks.map((link, position) => (
      position === index ? { ...link, [field]: value } : link
    )));
  }

  return (
    <div className={styles.headerWorkspace}>
      <section className={styles.card} aria-labelledby="header-preview-heading">
        <div className={styles.cardHeading}>
          <div>
            <h2 id="header-preview-heading">Storefront header preview</h2>
            <p>Uses your store’s theme. Changes appear here as you type.</p>
          </div>
          <div className={styles.segmented} role="group" aria-label="Preview width">
            <button type="button" aria-pressed={!mobile} onClick={() => setMobile(false)}>
              <DesktopWindowsOutlined fontSize="small" /> Responsive
            </button>
            <button type="button" aria-pressed={mobile} onClick={() => setMobile(true)}>
              <SmartphoneOutlined fontSize="small" /> Mobile
            </button>
          </div>
        </div>
        <div className={styles.previewStage}>
          <div className={styles.headerFrame} data-mobile={mobile}>
            <Header initialChrome={chrome} preview />
          </div>
        </div>
      </section>

      <section className={styles.card} aria-labelledby="header-copy-heading">
        <div className={styles.cardHeading}>
          <h2 id="header-copy-heading">Header content</h2>
          <label className={styles.selectLabel}>
            Section
            <select value={selectedGroup} onChange={(event) => setSelectedGroup(Number(event.target.value))}>
              {groups.map(({ label }, index) => <option key={label} value={index}>{label}</option>)}
            </select>
          </label>
        </div>
        <div className={styles.headerFields}>
          <div className={styles.fieldGrid}>
            {Object.entries(group.fields).map(([field, label]) => (
              <HeaderField key={field} label={label} value={header[field]} onChange={(value) => onChange(field, value)} />
            ))}
          </div>
          {group.aboutLinks && (
            <div className={styles.aboutLinks}>
              <h3>About menu links</h3>
              {aboutLinks.map((link, index) => (
                <fieldset className={styles.fieldGrid} key={index}>
                  <legend>Link {index + 1}</legend>
                  <HeaderField label="Label" value={link?.label} onChange={(value) => updateAboutLink(index, "label", value)} />
                  <HeaderField label="URL" value={link?.href} onChange={(value) => updateAboutLink(index, "href", value)} />
                </fieldset>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function HeaderField({ label, value, onChange }) {
  return (
    <label className={styles.field}>
      {label}
      <input value={value ?? ""} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}
