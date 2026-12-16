/**
 * Primitives du design system « Sahel Pro ».
 * Règles d'usage : docs/design-system.md.
 */
export { PageHeader, type PageHeaderProps, type Crumb } from "./PageHeader";
export { StatCard, KpiCard, type StatCardProps } from "./StatCard";
export { Money, MoneyText, type MoneyProps, type MoneyTextProps } from "./Money";
export { formatMoney, formatMoneyParts, type MoneyParts, type MoneyFormatOptions } from "./money-format";
export { StatusBadge, type StatusBadgeProps, type StatusTone } from "./StatusBadge";
export { PaymentMethodBadge, PaymentMethodMark, usePaymentMethodLabel, type PaymentMethodBadgeProps } from "./PaymentMethodBadge";
export {
  PAYMENT_METHODS, PAYMENT_METHOD_ORDER, PAYMENT_LOGOS, sortPaymentMethods, isPaymentMethodKey, paymentChartColor, type PaymentMethodKey,
} from "./payment-methods";
export { EmptyState, type EmptyStateProps } from "./EmptyState";
export { DataTable, type DataTableProps, type DataTableColumn, type DataTableMobileCard, type DataTablePagination } from "./DataTable";
export { FilterBar, type FilterBarProps } from "./FilterBar";
export { ConfirmDialog, type ConfirmDialogProps } from "./ConfirmDialog";
export { SectionCard, type SectionCardProps } from "./SectionCard";
export { PeriodSegmented, type PeriodSegmentedProps } from "./PeriodSegmented";
export { BrandMark, BrandLogo, type BrandMarkProps, type BrandLogoProps } from "./BrandMark";
