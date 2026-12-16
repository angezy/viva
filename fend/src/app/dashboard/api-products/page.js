"use client"

import { useEffect, useMemo, useState } from "react"
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CardHeader,
  Checkbox,
  FormControlLabel,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Grid,
  Skeleton,
  Snackbar,
  Stack,
  TextField,
  Typography,
} from "@mui/material"

const API_BASE_URL = ""
const IMPORT_CARD_HEIGHT = 340
const IMPORT_THUMB_SIZE = 100
const IMPORT_ACTIONS_HEIGHT = 56
const VARIANT_PRICE_FIELDS = [
  { key: "salePrice", label: "Selling price" },
  { key: "buyPrice", label: "Buy price / cost" },
]

function priceInput(value) {
  return Number.isFinite(value) ? value.toFixed(2) : ""
}

function importVariantSalePrice(variant, salePrice, salePriceOverride) {
  return variant.salePrice || (salePriceOverride ?? (priceInput(variant.rrp) || salePrice))
}

function formatRrp(min, max) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return "Unavailable"
  return min === max ? `$${min.toFixed(2)}` : `$${min.toFixed(2)}–$${max.toFixed(2)}`
}

function formatDate(value) {
  if (!value) return ""
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  return date.toLocaleString()
}

function cjStatusLabel(value) {
  const status = String(value || "not_attempted").toLowerCase()
  if (status === "connected") return "Connected in CJ"
  if (status === "saved") return "Saved in CJ — needs connection"
  if (status === "disabled") return "CJ sync disabled"
  if (status === "failed") return "CJ sync failed"
  return "Not synced to CJ"
}

function cjStatusColor(value) {
  const status = String(value || "not_attempted").toLowerCase()
  if (status === "connected") return "success"
  if (status === "saved") return "warning"
  if (status === "failed") return "error"
  return "default"
}

export default function ApiProductsPage() {
  const [mounted, setMounted] = useState(false)
  const [pid, setPid] = useState("") // sku/pid input
  const [salePriceOverride, setSalePriceOverride] = useState(null)
  const [buyPriceOverride, setBuyPriceOverride] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [syncingPid, setSyncingPid] = useState("")
  const [loading, setLoading] = useState(true)
  const [rows, setRows] = useState([])
  const [error, setError] = useState("")
  const [snack, setSnack] = useState("")
  const [ping, setPing] = useState({
    loading: true,
    ok: false,
    tokenPresent: false,
    tokenCached: false,
    tokenCooldownSeconds: 0,
    storeSyncEnabled: false,
    shopIdConfigured: false,
    connectionLogistics: "",
  })
  const [preview, setPreview] = useState(null)
  const [selectedVariants, setSelectedVariants] = useState([])
  const [lookupLoading, setLookupLoading] = useState(false)
  const [shops, setShops] = useState({ loading: true, items: [], error: "" })
  const [variantEditor, setVariantEditor] = useState(null)
  const salePrice = salePriceOverride ?? priceInput(preview?.rrpMin)
  const buyPrice = buyPriceOverride ?? priceInput(preview?.buyPrice ?? preview?.price)
  const plannedProfit = salePrice && buyPrice ? Number(salePrice) - Number(buyPrice) : null
  const variantChanges = variantEditor?.variants.flatMap((variant, index) => {
    const original = variantEditor.original[index]
    const changes = Object.fromEntries(["name", "salePrice", "buyPrice"]
      .filter((field) => variant[field].trim() !== original[field])
      .map((field) => [field, variant[field].trim()]))
    return Object.keys(changes).length ? [{ id: variant.id, ...changes }] : []
  }) ?? []

  const valid = useMemo(() => {
    const trimmedPid = pid.trim()
    const trimmedSalePrice = String(salePrice).trim()
    const trimmedBuyPrice = String(buyPrice).trim()
    const selected = selectedVariants.filter((variant) => variant.selected !== false)
    const variantPricesValid = selected.every((variant) => {
      const sale = importVariantSalePrice(variant, trimmedSalePrice, salePriceOverride)
      const buy = variant.buyPrice || trimmedBuyPrice
      return Number.isFinite(Number(sale)) && Number(sale) >= 0 && Number.isFinite(Number(buy)) && Number(buy) >= 0
    })
    return trimmedPid.length > 0 && trimmedSalePrice.length > 0 && trimmedBuyPrice.length > 0 && (!preview?.variants?.length || selected.length > 0) && variantPricesValid
      && Number.isFinite(Number(trimmedSalePrice)) && Number(Number(trimmedSalePrice)) >= 0
      && Number.isFinite(Number(trimmedBuyPrice)) && Number(Number(trimmedBuyPrice)) >= 0
  }, [pid, salePrice, salePriceOverride, buyPrice, preview, selectedVariants])

  async function runPing() {
    try {
      setPing((p) => ({ ...p, loading: true }))
      const res = await fetch(`${API_BASE_URL}/api/cj/ping`)
      const data = await res.json()
      setPing({
        loading: false,
        ok: !!data.ok,
        tokenPresent: !!data.tokenPresent,
        tokenCached: !!data.tokenCached,
        tokenCooldownSeconds: Number(data.tokenCooldownSeconds || 0),
        storeSyncEnabled: data.storeSyncEnabled !== false,
        shopIdConfigured: !!data.shopIdConfigured,
        connectionLogistics: data.connectionLogistics || "",
      })
    } catch (err) {
      setPing({ loading: false, ok: false, tokenPresent: false, tokenCached: false, tokenCooldownSeconds: 0 })
    }
  }

  async function loadRows() {
    try {
      setLoading(true)
      const res = await fetch(`${API_BASE_URL}/api/cj/products`)
      const data = await res.json()
      setRows(Array.isArray(data) ? data : [])
      setError("")
    } catch (err) {
      console.error("Failed to load CJ products", err)
      setError("Unable to load imported products")
    } finally {
      setLoading(false)
    }
  }

  async function loadShops() {
    try {
      setShops((current) => ({ ...current, loading: true, error: "" }))
      const res = await fetch(`${API_BASE_URL}/api/cj/shops`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || "Unable to check CJ shops")
      setShops({ loading: false, items: Array.isArray(data.shops) ? data.shops : [], error: "" })
    } catch (err) {
      setShops({ loading: false, items: [], error: err.message || "Unable to check CJ shops" })
    }
  }

  useEffect(() => {
    queueMicrotask(() => {
      setMounted(true)
      runPing()
      loadRows()
      loadShops()
    })
  }, [])

  async function handleLookup(event) {
    if (event) event.preventDefault()
    if (!pid.trim()) return
    setLookupLoading(true)
    setError("")
    try {
      const res = await fetch(`${API_BASE_URL}/api/cj/lookup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pid: pid.trim() }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (res.status === 429) {
          const wait = data?.retryAfterSeconds ? ` Try again in ${data.retryAfterSeconds}s.` : ""
          throw new Error((data?.error || "Rate limited.") + wait)
        }
        throw new Error(data?.error || "Lookup failed")
      }
      const product = data.product || null
      setPreview(product)
      if (salePriceOverride === "") setSalePriceOverride(null)
      if (buyPriceOverride === "") setBuyPriceOverride(null)
      setSelectedVariants((product?.variants || []).map((variant) => ({
        ...variant,
        selected: true,
        salePrice: null,
        buyPrice: buyPriceOverride || priceInput(variant.buyPrice),
      })))
      setSnack(`Fetched details for ${pid.trim()}`)
    } catch (err) {
      setPreview(null)
      setSelectedVariants([])
      setError(err.message || "Unable to fetch product")
    } finally {
      setLookupLoading(false)
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (!valid || submitting || lookupLoading) return
    const variants = selectedVariants.filter((variant) => variant.selected).map((variant) => ({
      id: variant.id,
      sku: variant.sku,
      name: variant.name,
      salePrice: importVariantSalePrice(variant, salePrice, salePriceOverride),
      buyPrice: variant.buyPrice || buyPrice,
    }))
    setSubmitting(true)
    try {
      const res = await fetch(`${API_BASE_URL}/api/cj/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pid: pid.trim(), salePrice, buyPrice, variants }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (res.status === 429) {
          const wait = data?.retryAfterSeconds ? ` Try again in ${data.retryAfterSeconds}s.` : ""
          throw new Error((data?.error || "Rate limited.") + wait)
        }
        throw new Error(data?.error || "Import failed")
      }
      const syncStatus = String(data.cjSync?.status || "").toLowerCase()
      setSnack(syncStatus === "connected"
        ? `Imported and connected ${pid.trim()} in CJ`
        : data.cjSync?.error
        ? `Imported locally. CJ: ${data.cjSync.error}`
        : `Imported product ${pid.trim()}`)
      setPid("")
      setSalePriceOverride(null)
      setBuyPriceOverride(null)
      setPreview(null)
      setSelectedVariants([])
      await loadRows()
    } catch (err) {
      setError(err.message || "Unable to import product")
    } finally {
      setSubmitting(false)
    }
  }

  async function handleConnect(importPid) {
    if (!importPid || syncingPid) return
    setSyncingPid(importPid)
    setSubmitting(true)
    setError("")
    try {
      const res = await fetch(`${API_BASE_URL}/api/cj/import/${encodeURIComponent(importPid)}/connect`, {
        method: "POST",
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || "CJ connection failed")
      setSnack(data.cjSync?.status === "connected"
        ? `Connected ${importPid} in CJ`
        : `CJ saved ${importPid}, but it still needs attention: ${data.cjSync?.error || "connection not completed"}`)
      await loadRows()
    } catch (err) {
      setError(err.message || "Unable to connect product in CJ")
    } finally {
      setSyncingPid("")
      setSubmitting(false)
    }
  }

  async function openVariantEditor(row) {
    const opening = { row, loading: true, saving: false, error: "", variants: [], original: [] }
    setVariantEditor(opening)
    try {
      const res = await fetch(`/api/cj/products/${row.productId}/variants`, { cache: "no-store" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Unable to load product variants.")
      const variants = data.variants.map((variant) => ({
        ...variant,
        salePrice: String(variant.salePrice),
        buyPrice: String(variant.buyPrice),
      }))
      setVariantEditor((current) => current === opening
        ? { ...opening, loading: false, variants, original: variants }
        : current)
    } catch (error) {
      setVariantEditor((current) => current === opening
        ? { ...opening, loading: false, error: error.message || "Unable to load product variants." }
        : current)
    }
  }

  function changeVariantField(id, field, value) {
    setVariantEditor((current) => ({
      ...current,
      variants: current.variants.map((variant) => variant.id === id ? { ...variant, [field]: value } : variant),
    }))
  }

  async function saveVariantEdits(event) {
    event.preventDefault()
    if (!variantEditor || variantEditor.saving || !variantChanges.length) return
    setVariantEditor((current) => ({ ...current, saving: true, error: "" }))
    try {
      const res = await fetch(`/api/cj/products/${variantEditor.row.productId}/variants`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ variants: variantChanges }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Unable to save product variants.")
      setVariantEditor(null)
      setSnack("Variant changes saved.")
      await loadRows()
    } catch (error) {
      setVariantEditor((current) => ({ ...current, saving: false, error: error.message || "Unable to save product variants." }))
    }
  }

  async function handleDelete(importPid) {
    if (!importPid) return
    if (!confirm(`Delete imported product ${importPid}? This will remove it from your Products table.`)) return
    setSubmitting(true)
    setError("")
    try {
      const res = await fetch(`${API_BASE_URL}/api/cj/import/${encodeURIComponent(importPid)}`, {
        method: "DELETE",
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data?.error || "Delete failed")
      }
      setSnack(`Deleted import ${importPid}`)
      await loadRows()
    } catch (err) {
      setError(err.message || "Unable to delete import")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Box sx={{ p: { xs: 2, md: 3 }, background: "#f8fafc", minHeight: "100vh" }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>
          Manage API Products
        </Typography>
        <Stack direction="row" spacing={1} alignItems="center">
          <Typography variant="caption" color={ping.ok ? "success.main" : "error.main"}>
            {ping.loading
              ? "Checking..."
              : !ping.tokenPresent
              ? "CJ API key missing"
              : ping.tokenCooldownSeconds > 0
              ? `Rate limited (${ping.tokenCooldownSeconds}s)`
              : ping.tokenCached
              ? "CJ token ready"
              : ping.ok
              ? "Config ok"
              : "Not configured"}
          </Typography>
          <Button size="small" variant="outlined" onClick={runPing} disabled={mounted && ping.loading}>
            Check
          </Button>
        </Stack>
      </Stack>
      <Typography variant="body2" sx={{ color: "text.secondary", mb: 3 }}>
        Enter a CJ SKU (or PID), set the selling price and record the supplier buy cost. Importing saves the site product in CJ and tries to connect it to the CJ product for fulfillment.
      </Typography>

      <Alert severity={ping.storeSyncEnabled ? "info" : "warning"} sx={{ mb: 3 }}>
        {ping.storeSyncEnabled
          ? shops.loading
            ? "CJ store sync is enabled; checking the authorized CJ shop..."
            : shops.error
            ? `CJ store sync is enabled, but the shop could not be checked: ${shops.error}`
            : shops.items.filter((shop) => shop.authorized).length === 0
            ? "No authorized CJ shop was found. Create/authorize the API shop in CJ before syncing products."
            : `CJ store sync is enabled for ${shops.items.filter((shop) => shop.authorized).length} authorized shop(s)${ping.shopIdConfigured ? " (configured shop selected)" : " (account API shop selected)"}. Logistics: ${ping.connectionLogistics || "not configured"}.`
          : "CJ store sync is disabled. Enable CJ_STORE_SYNC_ENABLED on the backend to show products in CJ."}
      </Alert>

      <Card sx={{ mb: 3 }}>
        <CardHeader title="Import product by SKU" subheader="Enter a CJ SKU (or PID) to fetch and import." />
        <CardContent>
          <Box component="form" onSubmit={handleSubmit}>
            <Grid container spacing={2}>
              <Grid
                size={{
                  xs: 12,
                  md: 5
                }}>
                <TextField
                  label="SKU (or PID)"
                  value={pid}
                  onChange={(e) => {
                    setPid(e.target.value)
                    setPreview(null)
                    setSelectedVariants([])
                  }}
                  disabled={lookupLoading || submitting}
                  fullWidth
                  required
                  placeholder="e.g. CJJJCWGY01212-Black"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault()
                      handleLookup()
                    }
                  }}
                />
              </Grid>
              <Grid
                size={{
                  xs: 12,
                  md: 3
                }}>
                <TextField
                  label="Sales price"
                  value={salePrice}
                  onChange={(e) => setSalePriceOverride(e.target.value)}
                  disabled={lookupLoading || submitting}
                  fullWidth
                  required
                  type="number"
                  inputProps={{ step: "0.01", min: "0" }}
                  placeholder="e.g. 19.99"
                />
              </Grid>
              <Grid
                size={{
                  xs: 12,
                  md: 3
                }}>
                <TextField
                  label="Buy price / cost"
                  value={buyPrice}
                  onChange={(e) => setBuyPriceOverride(e.target.value)}
                  disabled={lookupLoading || submitting}
                  fullWidth
                  required
                  type="number"
                  inputProps={{ step: "0.01", min: "0" }}
                  placeholder="e.g. 8.50"
                />
              </Grid>
              <Grid
                alignSelf="center"
                size={{
                  xs: 12,
                  md: 12
                }}>
                <Stack
                  direction={{ xs: "column", sm: "row" }}
                  spacing={1}
                  sx={{ mt: { xs: 1, md: 0 }, alignItems: { sm: "center" } }}
                >
                  <Button
                    variant="outlined"
                    type="button"
                    onClick={handleLookup}
                    disabled={!pid.trim() || lookupLoading || submitting}
                  >
                    {lookupLoading ? "Fetching..." : "Fetch Details"}
                  </Button>
                  <Button
                    variant="contained"
                    type="submit"
                    disabled={!valid || submitting || lookupLoading}
                    sx={{ minWidth: 180 }}
                  >
                    {submitting ? "Importing..." : "Import & Save"}
                  </Button>
                  <Button variant="outlined" type="button" onClick={loadRows} disabled={mounted && loading}>
                    Refresh
                  </Button>
                </Stack>
              </Grid>
            </Grid>
            {error && (
              <Typography color="error" sx={{ mt: 2 }}>
                {error}
              </Typography>
            )}
            {preview && (
              <Card variant="outlined" sx={{ mt: 2 }}>
                <CardContent>
                  <Grid container spacing={2}>
                    <Grid
                      size={{
                        xs: 12,
                        md: 4
                      }}>
                      <Box
                        sx={{
                          width: "100%",
                          height: 180,
                          background: `url(${preview.image}) center/cover`,
                          borderRadius: 2,
                          border: "1px solid #e2e8f0",
                        }}
                      />
                    </Grid>
                    <Grid
                      size={{
                        xs: 12,
                        md: 8
                      }}>
                      <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                        {preview.name}
                      </Typography>
                      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                        {preview.description || "No description"}
                      </Typography>
                      <Stack direction="row" useFlexGap spacing={2} flexWrap="wrap" sx={{ mb: 1 }}>
                        <Typography variant="body2">Category: {preview.category}</Typography>
                        <Typography variant="body2">Brand: {preview.brandName || "Generic"}</Typography>
                        {preview.supplierName && preview.supplierName !== preview.brandName && (
                          <Typography variant="body2">Supplier: {preview.supplierName}</Typography>
                        )}
                        <Typography variant="body2">Stock: {preview.stock ?? "Unavailable"}</Typography>
                      </Stack>
                      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                        Buyer reviews: {Number(preview.buyerReviewTotal || preview.buyerReviews?.length || 0)}
                      </Typography>
                      <Stack direction={{ xs: "column", sm: "row" }} spacing={{ xs: 0.5, sm: 2 }}>
                        <Typography variant="body2" sx={{ color: "primary.main", fontWeight: 700 }}>
                          Source price: {preview.priceText ? `USD ${preview.priceText}` : "Unavailable"}
                        </Typography>
                        <Typography variant="body2" sx={{ fontWeight: 700 }}>
                          CJ RRP: {preview.rrpText ? `USD ${preview.rrpText}` : "Unavailable"}
                        </Typography>
                      </Stack>
                      {preview.variants?.length > 0 && (
                        <Box sx={{ mt: 2 }}>
                          <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ sm: "center" }} sx={{ mb: 1 }}>
                            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Choose variants to publish ({selectedVariants.filter((variant) => variant.selected !== false).length}/{selectedVariants.length})</Typography>
                            <Stack direction="row" spacing={1}>
                              <Button size="small" onClick={() => setSelectedVariants((current) => current.map((variant) => ({ ...variant, selected: true })))}>Select all</Button>
                              <Button size="small" onClick={() => setSelectedVariants((current) => current.map((variant) => ({ ...variant, selected: false })))}>Clear</Button>
                            </Stack>
                          </Stack>
                          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1 }}>Only checked variants will be displayed and connected to CJ. Set a different selling or buy price per variant when needed.</Typography>
                          <Stack spacing={1}>
                            {selectedVariants.map((variant, index) => (
                              <Stack key={variant.id || variant.sku} direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ sm: "center" }} sx={{ p: 1, border: "1px solid #e2e8f0", borderRadius: 1 }}>
                                <FormControlLabel
                                  control={<Checkbox checked={variant.selected !== false} onChange={(event) => setSelectedVariants((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, selected: event.target.checked } : item))} />}
                                  label={
                                    <Box>
                                      <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>
                                        {variant.name}
                                      </Typography>
                                      {variant.name !== variant.sku && (
                                        <Typography variant="caption" color="text.secondary" sx={{ display: "block", overflowWrap: "anywhere" }}>
                                          {variant.sku}
                                        </Typography>
                                      )}
                                      <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                                        Stock: {variant.stock ?? "Unavailable"}
                                      </Typography>
                                      {variant.rrpText && <Typography variant="caption" color="text.secondary">CJ RRP: USD {variant.rrpText}</Typography>}
                                    </Box>
                                  }
                                  sx={{ flex: 1, mr: 0 }}
                                />
                                <TextField
                                  size="small"
                                  label="Sale"
                                  type="number"
                                  value={variant.salePrice ?? importVariantSalePrice(variant, salePrice, salePriceOverride)}
                                  placeholder={importVariantSalePrice(variant, salePrice, salePriceOverride)}
                                  onChange={(event) => setSelectedVariants((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, salePrice: event.target.value } : item))}
                                  inputProps={{ min: 0, step: "0.01" }}
                                  sx={{ width: 110 }}
                                />
                                <TextField size="small" label="Buy" type="number" value={variant.buyPrice || ""} onChange={(event) => setSelectedVariants((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, buyPrice: event.target.value } : item))} inputProps={{ min: 0, step: "0.01" }} sx={{ width: 110 }} />
                              </Stack>
                            ))}
                          </Stack>
                        </Box>
                      )}
                      {Number.isFinite(plannedProfit) && (
                        <Typography variant="body2" sx={{ mt: 0.5 }}>
                          Planned unit profit: ${plannedProfit.toFixed(2)}
                          {Number(salePrice) > 0 ? ` (${(plannedProfit / Number(salePrice) * 100).toFixed(1)}% margin)` : ""}
                        </Typography>
                      )}
                    </Grid>
                  </Grid>
                </CardContent>
              </Card>
            )}
          </Box>
        </CardContent>
      </Card>

      <Card>
        <CardHeader
          title="Imported products"
          subheader={loading ? <Skeleton variant="text" width={90} sx={{ display: "inline-block" }} /> : `${rows.length} item(s)`}
        />
        <Divider />
        <CardContent>
          {rows.length === 0 && !loading ? (
            <Typography variant="body2" color="text.secondary">
              No imported products yet. Add one using the PID form above.
            </Typography>
          ) : loading ? (
            <Stack spacing={2}>
              {Array.from({ length: 6 }).map((_, idx) => (
                <Card key={idx} variant="outlined" sx={{ height: IMPORT_CARD_HEIGHT, width: { xs: "100%", sm: "500px" }, maxWidth: "100%" }}>
                  <CardContent sx={{ height: "100%" }}>
                    <Box
                      sx={{
                        height: "100%",
                        display: "grid",
                        gridTemplateColumns: { xs: "84px minmax(0, 1fr)", sm: `${IMPORT_THUMB_SIZE}px minmax(0, 1fr) 120px` },
                        gridTemplateRows: "auto 1fr auto",
                        gap: 2,
                        alignItems: "start",
                      }}
                    >
                      <Skeleton variant="rounded" width={IMPORT_THUMB_SIZE} height={IMPORT_THUMB_SIZE} />
                      <Box sx={{ minWidth: 0 }}>
                        <Skeleton width="80%" height={26} />
                        <Skeleton width="55%" />
                        <Skeleton width="70%" />
                      </Box>
                      <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
                        <Skeleton width={70} height={26} />
                      </Box>

                      <Box sx={{ gridColumn: "1 / -1", minHeight: 0, overflow: "hidden" }}>
                        <Skeleton sx={{ mt: 1 }} />
                        <Skeleton width="80%" />
                      </Box>

                      <Box sx={{ gridColumn: "1 / -1", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <Skeleton variant="rounded" width={90} height={32} />
                        <Skeleton width={140} />
                      </Box>
                    </Box>
                  </CardContent>
                </Card>
              ))}
            </Stack>
          ) : (
            <Stack spacing={2}>
              {rows.map((row) => (
                <Card key={row.pid} variant="outlined" sx={{ minHeight: 380, width: "100%", maxWidth: 500 }}>
                  <CardContent sx={{ height: "100%" }}>
                    <Box
                      sx={{
                        height: "100%",
                        display: "grid",
                        gridTemplateColumns: { xs: "60px minmax(0, 1fr) auto", sm: `${IMPORT_THUMB_SIZE}px minmax(0, 1fr) 120px` },
                        gridTemplateRows: "auto 1fr auto",
                        gap: 2,
                        alignItems: "start",
                      }}
                    >
                      <Box
                        sx={{
                          width: { xs: 60, sm: IMPORT_THUMB_SIZE },
                          height: { xs: 60, sm: IMPORT_THUMB_SIZE },
                          borderRadius: 3,
                          border: "1px solid rgba(15,23,42,0.12)",
                          background: `url(${row.img || "https://picsum.photos/seed/cj-import/200/200"}) center/cover`,
                        }}
                        aria-label={row.name || row.pid}
                      />

                      <Box sx={{ minWidth: 0 }}>
                        <Typography
                          variant="subtitle1"
                          sx={{
                            fontWeight: 800,
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                            lineHeight: "22px",
                            maxHeight: 44,
                          }}
                        >
                          {row.name || `CJ Product ${row.pid}`}
                        </Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                          PID: {row.pid} • Product ID: {row.productId ?? "n/a"}
                        </Typography>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                            wordBreak: "break-all",
                          }}
                        >
                          Image path: {row.img ?? "n/a"}
                        </Typography>
                      </Box>

                      <Box sx={{ textAlign: "right" }}>
                        <Typography variant="subtitle1" color="primary" sx={{ fontWeight: 800 }}>
                          Sale ${Number(row.salePrice ?? row.price ?? 0).toFixed(2)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                          Buy ${Number(row.buyPrice || 0).toFixed(2)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                          CJ RRP {formatRrp(row.rrpMin, row.rrpMax)}
                        </Typography>
                        <Typography variant="caption" color={Number(row.unitProfit || 0) >= 0 ? "success.main" : "error.main"} sx={{ display: "block", fontWeight: 700 }}>
                          Profit ${Number(row.unitProfit || 0).toFixed(2)}
                        </Typography>
                      </Box>

                      <Box sx={{ gridColumn: "1 / -1", minHeight: 0, overflow: "hidden" }}>
                        {row.description && (
                          <Typography
                            variant="body2"
                            color="text.secondary"
                            sx={{
                              display: "-webkit-box",
                              WebkitLineClamp: 3,
                              WebkitBoxOrient: "vertical",
                              overflow: "hidden",
                              lineHeight: "20px",
                              maxHeight: 60,
                            }}
                          >
                            {row.description}
                          </Typography>
                        )}
                      </Box>

                      <Stack
                        spacing={1}
                        sx={{
                          gridColumn: "1 / -1",
                          minHeight: IMPORT_ACTIONS_HEIGHT,
                        }}
                      >
                        <Stack direction="row" useFlexGap spacing={1} flexWrap="wrap">
                          <Button
                            size="small"
                            variant="outlined"
                            disabled={submitting || !row.productId}
                            onClick={() => openVariantEditor(row)}
                            aria-label={`Edit variants for ${row.name || row.pid}`}
                          >
                            Edit variants
                          </Button>
                          <Button
                            size="small"
                            variant="outlined"
                            type="button"
                            disabled={submitting || syncingPid === row.pid}
                            onClick={() => handleConnect(row.pid)}
                          >
                            {syncingPid === row.pid ? "Syncing..." : "Sync to CJ"}
                          </Button>
                          <Button
                            size="small"
                            color="error"
                            variant="outlined"
                            type="button"
                            disabled={submitting}
                            onClick={() => handleDelete(row.pid)}
                          >
                            Delete
                          </Button>
                        </Stack>
                        <Stack direction="row" useFlexGap spacing={1} flexWrap="wrap" alignItems="center">
                          <Chip size="small" color={cjStatusColor(row.cjConnectionStatus)} label={cjStatusLabel(row.cjConnectionStatus)} />
                          {row.updatedAt && (
                            <Typography variant="caption" color="text.secondary">
                              Updated: {formatDate(row.updatedAt)}
                            </Typography>
                          )}
                        </Stack>
                      </Stack>
                    </Box>
                  </CardContent>
                </Card>
              ))}
            </Stack>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(variantEditor)}
        onClose={() => { if (!variantEditor?.saving) setVariantEditor(null) }}
        aria-labelledby="cj-variant-editor-title"
        fullWidth
        maxWidth="md"
      >
        {variantEditor && (
          <Box component="form" onSubmit={saveVariantEdits} sx={{ display: "flex", flexDirection: "column", minHeight: 0 }}>
            <DialogTitle id="cj-variant-editor-title">Edit variants</DialogTitle>
            <DialogContent dividers>
              <Stack spacing={2}>
                <Typography variant="subtitle1">{variantEditor.row.name || variantEditor.row.pid}</Typography>
                {variantEditor.error && <Alert severity="error">{variantEditor.error}</Alert>}
                {variantEditor.loading && <Typography role="status">Loading variants…</Typography>}
                {!variantEditor.loading && !variantEditor.error && !variantEditor.variants.length && (
                  <Typography color="text.secondary">This import has no saved variants. You can publish variants from the import form.</Typography>
                )}
                {variantEditor.variants.map((variant) => (
                  <Box key={variant.id} component="fieldset" sx={{ m: 0, p: 2, minWidth: 0, border: "1px solid", borderColor: "divider", borderRadius: 1 }}>
                    <Typography component="legend" variant="body2" sx={{ px: 0.5, overflowWrap: "anywhere" }}>
                      {variant.sku}
                    </Typography>
                    {variant.rrpText && (
                      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1.5 }}>
                        CJ RRP USD {variant.rrpText}
                      </Typography>
                    )}
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                      <TextField
                        label="Variant name"
                        value={variant.name}
                        onChange={(event) => changeVariantField(variant.id, "name", event.target.value)}
                        slotProps={{ htmlInput: { maxLength: 255 } }}
                        disabled={variantEditor.saving}
                        size="small"
                        fullWidth
                        required
                      />
                      {VARIANT_PRICE_FIELDS.map(({ key, label }) => (
                        <TextField
                          key={key}
                          label={label}
                          value={variant[key]}
                          onChange={(event) => changeVariantField(variant.id, key, event.target.value)}
                          slotProps={{ htmlInput: { min: 0, step: "0.0001" } }}
                          disabled={variantEditor.saving}
                          type="number"
                          size="small"
                          fullWidth
                          required
                        />
                      ))}
                    </Stack>
                  </Box>
                ))}
              </Stack>
            </DialogContent>
            <DialogActions>
              <Button type="button" onClick={() => setVariantEditor(null)} disabled={variantEditor.saving}>Cancel</Button>
              <Button type="submit" variant="contained" disabled={variantEditor.loading || variantEditor.saving || !variantChanges.length}>
                {variantEditor.saving ? "Saving…" : "Save changes"}
              </Button>
            </DialogActions>
          </Box>
        )}
      </Dialog>

      <Snackbar
        open={!!snack}
        autoHideDuration={3000}
        message={snack}
        onClose={() => setSnack("")}
      />
    </Box>
  );
}
