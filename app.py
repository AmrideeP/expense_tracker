#!/usr/bin/env python3
"""Simple Expense Tracker server backed by a CSV file (stdlib only)."""

from __future__ import annotations

import argparse
import calendar
import csv
import json
import math
import mimetypes
import os
import re
import tempfile
import threading
import uuid
from datetime import date as dt_date, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
CSV_HEADERS = ["id", "date", "type", "category", "description", "amount", "account_id"]
DELETED_CSV_HEADERS = [*CSV_HEADERS, "deleted_at"]
WISHLIST_CSV_HEADERS = [
    "id",
    "name",
    "category",
    "estimated_amount",
    "notes",
    "purchased",
    "purchased_at",
    "expense_id",
]
DEBT_CSV_HEADERS = [
    "id",
    "name",
    "lender",
    "total_due",
    "roi",
    "remaining_months",
    "emi_amount",
    "notes",
]
DEBT_PAYMENT_CSV_HEADERS = ["id", "debt_id", "date", "amount", "notes"]
ASSET_CSV_HEADERS = [
    "id",
    "section",
    "category",
    "name",
    "institution",
    "amount",
    "notes",
    "is_default",
]
FIXED_CSV_HEADERS = [
    "id",
    "name",
    "category",
    "amount",
    "due_day",
    "account_id",
    "notes",
]
FIXED_COMPLETION_CSV_HEADERS = [
    "id",
    "fixed_id",
    "month",
    "date",
    "amount",
    "expense_id",
]
PROFILE_CSV_HEADERS = ["id", "name", "updated_at"]
DELETED_RETENTION_DAYS = 90
DEFAULT_REMAINING_MONTHS = 60
MAX_JSON_BODY_BYTES = 5 * 1024 * 1024
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _reject_json_constant(token: str) -> None:
    raise ValueError(f"Invalid JSON numeric constant: {token}.")


class CSVStore:
    """Thread-safe CSV storage for income and expense records."""

    def __init__(self, csv_path: Path) -> None:
        self._lock = threading.Lock()
        self.csv_path = csv_path.resolve()
        self.deleted_path = self._derive_deleted_path(self.csv_path)
        self.wishlist_path = self._derive_wishlist_path(self.csv_path)
        self.debt_path = self._derive_debt_path(self.csv_path)
        self.debt_payments_path = self._derive_debt_payments_path(self.csv_path)
        self.assets_path = self._derive_assets_path(self.csv_path)
        self.fixed_path = self._derive_fixed_path(self.csv_path)
        self.fixed_completions_path = self._derive_fixed_completions_path(self.csv_path)
        self.profile_path = self._derive_profile_path(self.csv_path)
        self._ensure_file(self.csv_path, CSV_HEADERS)
        self._ensure_file(self.deleted_path, DELETED_CSV_HEADERS)
        self._ensure_file(self.wishlist_path, WISHLIST_CSV_HEADERS)
        self._ensure_file(self.debt_path, DEBT_CSV_HEADERS)
        self._ensure_file(self.debt_payments_path, DEBT_PAYMENT_CSV_HEADERS)
        self._ensure_file(self.assets_path, ASSET_CSV_HEADERS)
        self._ensure_file(self.fixed_path, FIXED_CSV_HEADERS)
        self._ensure_file(self.fixed_completions_path, FIXED_COMPLETION_CSV_HEADERS)
        self._ensure_file(self.profile_path, PROFILE_CSV_HEADERS)
        with self._lock:
            self._read_deleted_unlocked()

    @staticmethod
    def _derive_deleted_path(csv_path: Path) -> Path:
        return csv_path.with_name(f"{csv_path.stem}_deleted.csv")

    @staticmethod
    def _derive_wishlist_path(csv_path: Path) -> Path:
        return csv_path.with_name(f"{csv_path.stem}_wishlist.csv")

    @staticmethod
    def _derive_debt_path(csv_path: Path) -> Path:
        return csv_path.with_name(f"{csv_path.stem}_debts.csv")

    @staticmethod
    def _derive_debt_payments_path(csv_path: Path) -> Path:
        return csv_path.with_name(f"{csv_path.stem}_debt_payments.csv")

    @staticmethod
    def _derive_assets_path(csv_path: Path) -> Path:
        return csv_path.with_name(f"{csv_path.stem}_assets.csv")

    @staticmethod
    def _derive_fixed_path(csv_path: Path) -> Path:
        return csv_path.with_name(f"{csv_path.stem}_fixed.csv")

    @staticmethod
    def _derive_fixed_completions_path(csv_path: Path) -> Path:
        return csv_path.with_name(f"{csv_path.stem}_fixed_completions.csv")

    @staticmethod
    def _derive_profile_path(csv_path: Path) -> Path:
        return csv_path.with_name(f"{csv_path.stem}_profile.csv")

    @staticmethod
    def compute_emi(principal: float, annual_roi: float, months: int) -> float:
        if months <= 0:
            return round(principal, 2)
        monthly_rate = annual_roi / 12.0 / 100.0
        if monthly_rate == 0:
            return round(principal / months, 2)
        factor = (1.0 + monthly_rate) ** months
        return round(principal * monthly_rate * factor / (factor - 1.0), 2)

    @staticmethod
    def compute_months_left(principal: float, annual_roi: float, emi: float) -> int:
        if principal <= 0 or emi <= 0:
            raise ValueError("Amount due and EMI must be greater than zero.")
        monthly_rate = annual_roi / 12.0 / 100.0
        if monthly_rate == 0:
            return max(1, math.ceil(principal / emi - 1e-9))
        min_interest = principal * monthly_rate
        if emi <= min_interest:
            raise ValueError(
                f"EMI must be greater than monthly interest (₹{min_interest:,.2f}) to calculate Months Left."
            )
        months = -math.log(1.0 - (principal * monthly_rate) / emi) / math.log(
            1.0 + monthly_rate
        )
        return max(1, math.ceil(months - 1e-9))

    @staticmethod
    def _parse_finite_float(raw: object, field_name: str) -> float:
        try:
            value = float(str(raw).strip())
        except (TypeError, ValueError) as exc:
            raise ValueError(f"{field_name} must be a valid number.") from exc
        if not math.isfinite(value):
            raise ValueError(f"{field_name} must be a finite number.")
        return round(value, 2)

    @staticmethod
    def _parse_int_field(raw: object, field_name: str) -> int:
        try:
            value = float(str(raw).strip())
        except (TypeError, ValueError) as exc:
            raise ValueError(f"{field_name} must be a whole number.") from exc
        if not math.isfinite(value) or not value.is_integer():
            raise ValueError(f"{field_name} must be a whole number.")
        return int(value)

    @staticmethod
    def _unique_id(existing_ids: set[str], prefix: str = "") -> str:
        while True:
            candidate = f"{prefix}{uuid.uuid4().hex[:8]}"
            if candidate not in existing_ids:
                return candidate

    @staticmethod
    def _snapshot_files(paths: list[Path]) -> dict[Path, bytes | None]:
        snapshot: dict[Path, bytes | None] = {}
        for path in paths:
            snapshot[path] = path.read_bytes() if path.exists() else None
        return snapshot

    @staticmethod
    def _restore_files(snapshot: dict[Path, bytes | None]) -> None:
        for path, content in snapshot.items():
            try:
                if content is None:
                    if path.exists():
                        path.unlink()
                else:
                    existing_mode = (path.stat().st_mode & 0o777) if path.exists() else 0o644
                    tmp_path: str | None = None
                    try:
                        with tempfile.NamedTemporaryFile(
                            mode="wb",
                            dir=path.parent,
                            prefix=f".{path.stem}.rollback.",
                            suffix=".tmp",
                            delete=False,
                        ) as fh:
                            tmp_path = fh.name
                            fh.write(content)
                            fh.flush()
                            os.fsync(fh.fileno())
                        os.chmod(tmp_path, existing_mode)
                        os.replace(tmp_path, path)
                        tmp_path = None
                    finally:
                        if tmp_path is not None:
                            try:
                                os.unlink(tmp_path)
                            except OSError:
                                pass
            except OSError:
                pass

    @classmethod
    def _validate_date(
        cls, raw: object, field_name: str = "Date", default_today: bool = True
    ) -> str:
        text = str(raw if raw is not None else "").strip()
        if not text:
            if default_today:
                return dt_date.today().isoformat()
            raise ValueError(f"{field_name} is required.")
        if not DATE_RE.fullmatch(text):
            raise ValueError(f"{field_name} must be in YYYY-MM-DD format.")
        try:
            dt_date.fromisoformat(text)
        except ValueError as exc:
            raise ValueError(f"{field_name} is not a valid calendar date.") from exc
        return text

    @classmethod
    def _resolve_debt_terms(
        cls,
        total_due: float,
        roi: float,
        months_raw: str,
        emi_raw: str,
    ) -> tuple[int, float]:
        has_months = bool(months_raw)
        has_emi = bool(emi_raw)

        if has_emi:
            emi_amount = cls._parse_finite_float(emi_raw, "EMI amount")
            if emi_amount <= 0:
                raise ValueError("EMI amount must be greater than zero.")
        else:
            emi_amount = 0.0

        if has_months:
            remaining_months = cls._parse_int_field(months_raw, "Remaining months")
            if remaining_months <= 0:
                raise ValueError("Remaining months must be at least 1.")
        elif has_emi:
            remaining_months = cls.compute_months_left(total_due, roi, emi_amount)
        else:
            remaining_months = DEFAULT_REMAINING_MONTHS

        if not has_emi:
            emi_amount = cls.compute_emi(total_due, roi, remaining_months)

        return remaining_months, emi_amount

    @staticmethod
    def _now() -> datetime:
        return datetime.now().astimezone()

    @classmethod
    def _now_iso(cls) -> str:
        return cls._now().isoformat(timespec="seconds")

    @staticmethod
    def _parse_deleted_at(value: str) -> datetime | None:
        text = (value or "").strip()
        if not text:
            return None
        try:
            parsed = datetime.fromisoformat(text)
        except ValueError:
            return None
        if parsed.tzinfo is None:
            parsed = parsed.astimezone()
        return parsed

    @staticmethod
    def _atomic_write_csv(
        path: Path,
        fieldnames: list[str],
        records: list[dict[str, object]],
    ) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        existing_mode = (path.stat().st_mode & 0o777) if path.exists() else 0o644
        tmp_path: str | None = None
        try:
            with tempfile.NamedTemporaryFile(
                mode="w",
                newline="",
                encoding="utf-8",
                dir=path.parent,
                prefix=f".{path.stem}.",
                suffix=".tmp",
                delete=False,
            ) as fh:
                tmp_path = fh.name
                writer = csv.DictWriter(fh, fieldnames=fieldnames)
                writer.writeheader()
                for record in records:
                    writer.writerow(record)
                fh.flush()
                os.fsync(fh.fileno())
            os.chmod(tmp_path, existing_mode)
            os.replace(tmp_path, path)
            tmp_path = None
        finally:
            if tmp_path is not None:
                try:
                    os.unlink(tmp_path)
                except OSError:
                    pass

    @classmethod
    def _ensure_file(cls, path: Path, headers: list[str] | None = None) -> None:
        fieldnames = headers or CSV_HEADERS
        path.parent.mkdir(parents=True, exist_ok=True)
        if not path.exists() or path.stat().st_size == 0:
            cls._atomic_write_csv(path, fieldnames, [])

    def _normalize_row(self, raw: dict[str, str]) -> dict[str, object] | None:
        tx_type = (raw.get("type") or "").strip().lower()
        if tx_type not in ("income", "expense", "withdrawal"):
            return None

        try:
            amount = round(float((raw.get("amount") or "0").strip()), 2)
        except ValueError:
            return None
        if not math.isfinite(amount):
            return None

        if amount < 0:
            amount = abs(amount)

        tx_id = (raw.get("id") or "").strip() or uuid.uuid4().hex[:8]
        tx_date = (raw.get("date") or "").strip() or dt_date.today().isoformat()
        category = (raw.get("category") or "Other").strip() or "Other"
        description = (raw.get("description") or "").strip()

        return {
            "id": tx_id,
            "date": tx_date,
            "type": tx_type,
            "category": category,
            "description": description,
            "amount": amount,
            "account_id": (raw.get("account_id") or "").strip(),
        }

    def _read_rows_unlocked(self) -> list[dict[str, object]]:
        self._ensure_file(self.csv_path)
        rows: list[dict[str, object]] = []
        with self.csv_path.open("r", newline="", encoding="utf-8-sig") as fh:
            reader = csv.DictReader(fh)
            for raw in reader:
                normalized = self._normalize_row(raw)
                if normalized is not None:
                    rows.append(normalized)
        rows.sort(key=lambda r: (str(r["date"]), str(r["id"])), reverse=True)
        return rows

    def _write_rows_to_path_unlocked(
        self,
        path: Path,
        rows: list[dict[str, object]],
        headers: list[str] | None = None,
    ) -> None:
        fieldnames = headers or CSV_HEADERS
        records: list[dict[str, object]] = []
        for row in rows:
            record: dict[str, object] = {
                "id": row["id"],
                "date": row["date"],
                "type": row["type"],
                "category": row["category"],
                "description": row["description"],
                "amount": f"{float(row['amount']):.2f}",
                "account_id": str(row.get("account_id") or ""),
            }
            if "deleted_at" in fieldnames:
                record["deleted_at"] = row.get("deleted_at", "")
            records.append(record)
        self._atomic_write_csv(path, fieldnames, records)

    def _write_rows_unlocked(self, rows: list[dict[str, object]]) -> None:
        self._write_rows_to_path_unlocked(self.csv_path, rows, CSV_HEADERS)

    def _write_deleted_unlocked(self, rows: list[dict[str, object]]) -> None:
        self._write_rows_to_path_unlocked(self.deleted_path, rows, DELETED_CSV_HEADERS)

    def _read_deleted_unlocked(self) -> list[dict[str, object]]:
        self._ensure_file(self.deleted_path, DELETED_CSV_HEADERS)
        now = self._now()
        cutoff = now - timedelta(days=DELETED_RETENTION_DAYS)
        kept: list[dict[str, object]] = []
        dirty = False

        with self.deleted_path.open("r", newline="", encoding="utf-8-sig") as fh:
            reader = csv.DictReader(fh)
            if list(reader.fieldnames or []) != DELETED_CSV_HEADERS:
                dirty = True
            for raw in reader:
                normalized = self._normalize_row(raw)
                if normalized is None:
                    dirty = True
                    continue
                deleted_at = self._parse_deleted_at(raw.get("deleted_at") or "")
                if deleted_at is None:
                    deleted_at = now
                    dirty = True
                if deleted_at <= cutoff:
                    dirty = True
                    continue
                normalized["deleted_at"] = deleted_at.isoformat(timespec="seconds")
                kept.append(normalized)

        if dirty:
            self._write_deleted_unlocked(kept)
        return kept

    def get_summary(self) -> dict[str, object]:
        with self._lock:
            rows = self._read_rows_unlocked()
            deleted_rows = self._read_deleted_unlocked()
            assets = self._read_assets_unlocked()
            bank_accounts = sorted(
            (a for a in assets if a["section"] == "bank"),
            key=lambda a: not bool(a.get("is_default")),
        )
            default_account_id = next(
                (str(a["id"]) for a in bank_accounts if a.get("is_default")), ""
            )
            total_income = round(
                sum(float(r["amount"]) for r in rows if r["type"] == "income"), 2
            )
            total_expenses = round(
                sum(float(r["amount"]) for r in rows if r["type"] == "expense"), 2
            )
            total_withdrawals = round(
                sum(float(r["amount"]) for r in rows if r["type"] == "withdrawal"), 2
            )
            return {
                "csv_path": str(self.csv_path),
                "csv_name": self.csv_path.name,
                "transactions": rows,
                "deleted": list(reversed(deleted_rows)),
                "deleted_retention_days": DELETED_RETENTION_DAYS,
                "bank_accounts": bank_accounts,
                "default_account_id": default_account_id,
                "total_income": total_income,
                "total_expenses": total_expenses,
                "total_withdrawals": total_withdrawals,
                "net_balance": round(total_income - total_expenses, 2),
            }

    def _get_default_bank_id_unlocked(
        self, assets: list[dict[str, object]] | None = None
    ) -> str:
        items = self._read_assets_unlocked() if assets is None else assets
        for item in items:
            if item["section"] == "bank" and item.get("is_default"):
                return str(item["id"])
        return ""

    def _resolve_tx_account_id_unlocked(
        self, raw_account_id: object, assets: list[dict[str, object]]
    ) -> str:
        account_id = str(raw_account_id if raw_account_id is not None else "").strip()
        if not account_id:
            return self._get_default_bank_id_unlocked(assets)
        if account_id.lower() == "cash":
            return "cash"
        if any(a["section"] == "bank" and str(a["id"]) == account_id for a in assets):
            return account_id
        raise ValueError("Selected bank account was not found.")

    def _adjust_bank_balance_unlocked(
        self,
        account_id: str,
        tx_type: str,
        amount: float,
        multiplier: int,
    ) -> dict[str, object] | None:
        acct = str(account_id or "").strip()
        if not acct or acct.lower() == "cash":
            return None
        if tx_type == "income":
            delta = float(amount) * multiplier
        elif tx_type == "expense":
            delta = -float(amount) * multiplier
        else:
            return None

        assets = self._read_assets_unlocked()
        target = next(
            (a for a in assets if a["section"] == "bank" and str(a["id"]) == acct),
            None,
        )
        if target is None:
            return None
        target["amount"] = round(float(target["amount"]) + delta, 2)
        self._write_assets_unlocked(assets)
        return target

    def _active_fixed_completion_expense_ids_unlocked(self) -> set[str]:
        completions = self._read_fixed_completions_unlocked()
        return {
            str(c.get("expense_id") or f"fixed_{c['fixed_id']}_{c['month']}")
            for c in completions
        }

    def add(self, payload: dict[str, object]) -> dict[str, object]:
        tx_type = str(payload.get("type", "")).strip().lower()
        if tx_type not in ("income", "expense", "withdrawal"):
            raise ValueError("Type must be 'income', 'expense', or 'withdrawal'.")

        amount = self._parse_finite_float(payload.get("amount", ""), "Amount")
        if amount <= 0:
            raise ValueError("Amount must be greater than zero.")

        tx_date = self._validate_date(payload.get("date", ""), "Date")
        category = str(payload.get("category", "")).strip() or "Other"
        description = str(payload.get("description", "")).strip()
        if not description:
            raise ValueError("Description is required.")

        with self._lock:
            assets = self._read_assets_unlocked()
            if tx_type == "withdrawal":
                account_id = ""
            else:
                account_id = self._resolve_tx_account_id_unlocked(
                    payload.get("account_id", ""), assets
                )
            rows = self._read_rows_unlocked()
            existing_ids = {str(r["id"]) for r in rows}
            record: dict[str, object] = {
                "id": self._unique_id(existing_ids),
                "date": tx_date,
                "type": tx_type,
                "category": category,
                "description": description,
                "amount": amount,
                "account_id": account_id,
            }
            rows.append(record)
            snap = self._snapshot_files([self.csv_path, self.assets_path])
            try:
                self._write_rows_unlocked(rows)
                self._adjust_bank_balance_unlocked(account_id, tx_type, amount, 1)
            except Exception:
                self._restore_files(snap)
                raise
        return record

    def delete(self, tx_id: str) -> dict[str, object] | None:
        with self._lock:
            rows = self._read_rows_unlocked()
            removed: dict[str, object] | None = None
            kept: list[dict[str, object]] = []
            for row in rows:
                if removed is None and str(row["id"]) == tx_id:
                    removed = row
                else:
                    kept.append(row)
            if removed is None:
                return None
            rid = str(removed["id"])
            if rid.startswith("loanpay_"):
                raise ValueError(
                    "This expense is linked to a loan payment. Delete it on the Debt page so the loan principal stays in sync."
                )
            if rid.startswith("fixed_") and rid in self._active_fixed_completion_expense_ids_unlocked():
                raise ValueError(
                    "This expense is linked to a fixed expense completion. Unmark it on the Fixed Expenses page so it stays in sync."
                )
            removed_with_ts = {**removed, "deleted_at": self._now_iso()}
            deleted_rows = self._read_deleted_unlocked()
            deleted_rows.append(removed_with_ts)
            snap = self._snapshot_files([self.csv_path, self.deleted_path, self.assets_path])
            try:
                self._write_rows_unlocked(kept)
                self._write_deleted_unlocked(deleted_rows)
                self._adjust_bank_balance_unlocked(
                    str(removed.get("account_id") or ""),
                    str(removed["type"]),
                    float(removed["amount"]),
                    -1,
                )
            except Exception:
                self._restore_files(snap)
                raise
            return removed_with_ts

    def delete_month(self, month_key: str) -> tuple[list[dict[str, object]], int, int]:
        key = month_key.strip()
        if not re.fullmatch(r"\d{4}-\d{2}", key):
            raise ValueError("Month must be in YYYY-MM format.")

        with self._lock:
            rows = self._read_rows_unlocked()
            active_fixed_ids = self._active_fixed_completion_expense_ids_unlocked()
            removed: list[dict[str, object]] = []
            kept: list[dict[str, object]] = []
            skipped_loan_payments = 0
            skipped_fixed_expenses = 0
            for row in rows:
                if str(row["date"]).startswith(f"{key}-"):
                    rid = str(row["id"])
                    if rid.startswith("loanpay_"):
                        skipped_loan_payments += 1
                        kept.append(row)
                    elif rid.startswith("fixed_") and rid in active_fixed_ids:
                        skipped_fixed_expenses += 1
                        kept.append(row)
                    else:
                        removed.append(row)
                else:
                    kept.append(row)
            if not removed:
                return [], skipped_loan_payments, skipped_fixed_expenses

            now_iso = self._now_iso()
            deleted_rows = self._read_deleted_unlocked()
            stamped = [{**row, "deleted_at": now_iso} for row in removed]
            deleted_rows.extend(stamped)
            snap = self._snapshot_files([self.csv_path, self.deleted_path, self.assets_path])
            try:
                self._write_rows_unlocked(kept)
                self._write_deleted_unlocked(deleted_rows)
                for row in removed:
                    self._adjust_bank_balance_unlocked(
                        str(row.get("account_id") or ""),
                        str(row["type"]),
                        float(row["amount"]),
                        -1,
                    )
            except Exception:
                self._restore_files(snap)
                raise
            return stamped, skipped_loan_payments, skipped_fixed_expenses

    def undo_delete(self) -> dict[str, object] | None:
        with self._lock:
            deleted_rows = self._read_deleted_unlocked()
            if not deleted_rows:
                return None
            restored = deleted_rows.pop()
            restored.pop("deleted_at", None)
            rows = self._read_rows_unlocked()
            rows.append(restored)
            snap = self._snapshot_files([self.csv_path, self.deleted_path, self.assets_path])
            try:
                self._write_rows_unlocked(rows)
                self._write_deleted_unlocked(deleted_rows)
                self._adjust_bank_balance_unlocked(
                    str(restored.get("account_id") or ""),
                    str(restored["type"]),
                    float(restored["amount"]),
                    1,
                )
            except Exception:
                self._restore_files(snap)
                raise
            return restored

    def restore_deleted(self, tx_id: str) -> dict[str, object] | None:
        with self._lock:
            deleted_rows = self._read_deleted_unlocked()
            restored: dict[str, object] | None = None
            remaining: list[dict[str, object]] = []
            for row in deleted_rows:
                if restored is None and str(row["id"]) == tx_id:
                    restored = row
                else:
                    remaining.append(row)
            if restored is None:
                return None
            restored.pop("deleted_at", None)
            rows = self._read_rows_unlocked()
            rows.append(restored)
            snap = self._snapshot_files([self.csv_path, self.deleted_path, self.assets_path])
            try:
                self._write_rows_unlocked(rows)
                self._write_deleted_unlocked(remaining)
                self._adjust_bank_balance_unlocked(
                    str(restored.get("account_id") or ""),
                    str(restored["type"]),
                    float(restored["amount"]),
                    1,
                )
            except Exception:
                self._restore_files(snap)
                raise
            return restored

    def clear_deleted(self) -> int:
        with self._lock:
            deleted_rows = self._read_deleted_unlocked()
            count = len(deleted_rows)
            self._write_deleted_unlocked([])
            return count

    def _normalize_wishlist_row(self, raw: dict[str, str]) -> dict[str, object] | None:
        name = (raw.get("name") or "").strip()
        if not name:
            return None
        try:
            estimated_amount = round(float((raw.get("estimated_amount") or "0").strip()), 2)
        except ValueError:
            return None
        if not math.isfinite(estimated_amount):
            return None
        if estimated_amount < 0:
            estimated_amount = abs(estimated_amount)

        purchased_raw = (raw.get("purchased") or "").strip().lower()
        purchased = purchased_raw in ("true", "1", "yes")
        return {
            "id": (raw.get("id") or "").strip() or uuid.uuid4().hex[:8],
            "name": name,
            "category": (raw.get("category") or "Shopping").strip() or "Shopping",
            "estimated_amount": estimated_amount,
            "notes": (raw.get("notes") or "").strip(),
            "purchased": purchased,
            "purchased_at": (raw.get("purchased_at") or "").strip() if purchased else "",
            "expense_id": (raw.get("expense_id") or "").strip() if purchased else "",
        }

    def _read_wishlist_unlocked(self) -> list[dict[str, object]]:
        self._ensure_file(self.wishlist_path, WISHLIST_CSV_HEADERS)
        rows: list[dict[str, object]] = []
        with self.wishlist_path.open("r", newline="", encoding="utf-8-sig") as fh:
            reader = csv.DictReader(fh)
            for raw in reader:
                normalized = self._normalize_wishlist_row(raw)
                if normalized is not None:
                    rows.append(normalized)
        return rows

    def _write_wishlist_unlocked(self, rows: list[dict[str, object]]) -> None:
        records = [
            {
                "id": row["id"],
                "name": row["name"],
                "category": row["category"],
                "estimated_amount": f"{float(row['estimated_amount']):.2f}",
                "notes": row["notes"],
                "purchased": "true" if row["purchased"] else "false",
                "purchased_at": row.get("purchased_at", ""),
                "expense_id": row.get("expense_id", ""),
            }
            for row in rows
        ]
        self._atomic_write_csv(self.wishlist_path, WISHLIST_CSV_HEADERS, records)

    def _wishlist_summary_unlocked(self, items: list[dict[str, object]]) -> dict[str, object]:
        pending = [i for i in items if not i["purchased"]]
        purchased = [i for i in items if i["purchased"]]
        ordered = [*pending, *list(reversed(purchased))]
        return {
            "items": ordered,
            "pending_count": len(pending),
            "purchased_count": len(purchased),
            "pending_total": round(sum(float(i["estimated_amount"]) for i in pending), 2),
            "purchased_total": round(sum(float(i["estimated_amount"]) for i in purchased), 2),
        }

    def get_wishlist(self) -> dict[str, object]:
        with self._lock:
            items = self._read_wishlist_unlocked()
            return self._wishlist_summary_unlocked(items)

    def add_wishlist_item(self, payload: dict[str, object]) -> dict[str, object]:
        name = str(payload.get("name", "")).strip()
        if not name:
            raise ValueError("Item name is required.")
        estimated_amount = self._parse_finite_float(
            payload.get("estimated_amount", ""), "Estimated price"
        )
        if estimated_amount <= 0:
            raise ValueError("Estimated price must be greater than zero.")

        category = str(payload.get("category", "")).strip() or "Shopping"
        notes = str(payload.get("notes", "")).strip()
        item: dict[str, object] = {
            "id": uuid.uuid4().hex[:8],
            "name": name,
            "category": category,
            "estimated_amount": estimated_amount,
            "notes": notes,
            "purchased": False,
            "purchased_at": "",
            "expense_id": "",
        }
        with self._lock:
            items = self._read_wishlist_unlocked()
            items.insert(0, item)
            self._write_wishlist_unlocked(items)
            return {"item": item, **self._wishlist_summary_unlocked(items)}

    def purchase_wishlist_item(
        self, item_id: str, tx_date: str | None = None
    ) -> dict[str, object]:
        with self._lock:
            items = self._read_wishlist_unlocked()
            target = next((i for i in items if str(i["id"]) == item_id), None)
            if target is None:
                raise LookupError("Wishlist item not found.")
            if target["purchased"]:
                raise ValueError("This item is already marked as purchased.")

            expense_date = self._validate_date(tx_date, "Date")
            default_bank_id = self._get_default_bank_id_unlocked()
            rows = self._read_rows_unlocked()
            existing_ids = {str(r["id"]) for r in rows}
            expense_record: dict[str, object] = {
                "id": self._unique_id(existing_ids),
                "date": expense_date,
                "type": "expense",
                "category": str(target["category"]),
                "description": str(target["name"]),
                "amount": float(target["estimated_amount"]),
                "account_id": default_bank_id,
            }

            rows.append(expense_record)
            target["purchased"] = True
            target["purchased_at"] = self._now_iso()
            target["expense_id"] = str(expense_record["id"])
            snap = self._snapshot_files([self.csv_path, self.assets_path, self.wishlist_path])
            try:
                self._write_rows_unlocked(rows)
                self._adjust_bank_balance_unlocked(
                    default_bank_id,
                    "expense",
                    float(expense_record["amount"]),
                    1,
                )
                self._write_wishlist_unlocked(items)
            except Exception:
                self._restore_files(snap)
                raise

            return {
                "item": target,
                "transaction": expense_record,
                **self._wishlist_summary_unlocked(items),
            }

    def delete_wishlist_item(self, item_id: str) -> dict[str, object]:
        with self._lock:
            items = self._read_wishlist_unlocked()
            kept = [i for i in items if str(i["id"]) != item_id]
            if len(kept) == len(items):
                raise LookupError("Wishlist item not found.")
            self._write_wishlist_unlocked(kept)
            return self._wishlist_summary_unlocked(kept)

    def _normalize_debt_row(self, raw: dict[str, str]) -> dict[str, object] | None:
        name = (raw.get("name") or "").strip()
        if not name:
            return None
        try:
            total_due = round(float((raw.get("total_due") or "0").strip()), 2)
            roi = round(float((raw.get("roi") or "0").strip()), 2)
            months_float = float((raw.get("remaining_months") or "1").strip())
        except ValueError:
            return None
        if not (math.isfinite(total_due) and math.isfinite(roi) and math.isfinite(months_float)):
            return None
        remaining_months = int(months_float)
        if total_due < 0:
            total_due = abs(total_due)
        if roi < 0:
            roi = 0.0
        if remaining_months < 0:
            remaining_months = 0
        if total_due > 0 and remaining_months == 0:
            remaining_months = 1

        emi_raw = (raw.get("emi_amount") or "").strip()
        try:
            emi_amount = round(float(emi_raw), 2) if emi_raw else 0.0
        except ValueError:
            emi_amount = 0.0
        if not math.isfinite(emi_amount):
            emi_amount = 0.0
        if total_due == 0:
            emi_amount = 0.0
        elif emi_amount <= 0:
            emi_amount = self.compute_emi(total_due, roi, remaining_months)

        monthly_interest = round(total_due * (roi / 12.0 / 100.0), 2)
        return {
            "id": (raw.get("id") or "").strip() or uuid.uuid4().hex[:8],
            "name": name,
            "lender": (raw.get("lender") or "").strip(),
            "total_due": total_due,
            "roi": roi,
            "remaining_months": remaining_months,
            "emi_amount": emi_amount,
            "monthly_interest": monthly_interest,
            "emi_warning": total_due > 0 and emi_amount > 0 and emi_amount <= monthly_interest,
            "notes": (raw.get("notes") or "").strip(),
        }

    def _remove_debt_emi_transactions_unlocked(
        self,
        debt_id: str,
        payment_ids: set[str] | None = None,
        only_after_month: str | None = None,
    ) -> None:
        prefix = f"loan_{debt_id}_"
        pay_ids = {f"loanpay_{pid}" for pid in (payment_ids or set())}
        rows = self._read_rows_unlocked()
        kept: list[dict[str, object]] = []
        removed_active: list[dict[str, object]] = []
        for r in rows:
            rid = str(r["id"])
            if rid in pay_ids:
                removed_active.append(r)
                continue
            if rid.startswith(prefix):
                if only_after_month is None or str(r["date"])[:7] > only_after_month:
                    removed_active.append(r)
                    continue
            kept.append(r)
        if len(kept) != len(rows):
            self._write_rows_unlocked(kept)
            for r in removed_active:
                self._adjust_bank_balance_unlocked(
                    str(r.get("account_id") or ""),
                    str(r["type"]),
                    float(r["amount"]),
                    -1,
                )

        deleted_rows = self._read_deleted_unlocked()
        kept_deleted: list[dict[str, object]] = []
        for r in deleted_rows:
            rid = str(r["id"])
            if rid in pay_ids:
                continue
            if rid.startswith(prefix):
                if only_after_month is None or str(r["date"])[:7] > only_after_month:
                    continue
            kept_deleted.append(r)
        if len(kept_deleted) != len(deleted_rows):
            self._write_deleted_unlocked(kept_deleted)

    def _add_debt_payment_transaction_unlocked(
        self, loan: dict[str, object], payment: dict[str, object]
    ) -> None:
        tx_id = f"loanpay_{payment['id']}"
        rows = self._read_rows_unlocked()
        if any(str(r["id"]) == tx_id for r in rows):
            return
        note = str(payment.get("notes") or "").strip()
        desc = f"{loan['name']} — {note}" if note else f"{loan['name']} payment"
        default_bank_id = self._get_default_bank_id_unlocked()
        pay_amount = round(float(payment["amount"]), 2)
        rows.append(
            {
                "id": tx_id,
                "date": str(payment["date"]),
                "type": "expense",
                "category": "Loan Payment",
                "description": desc,
                "amount": pay_amount,
                "account_id": default_bank_id,
            }
        )
        self._write_rows_unlocked(rows)
        self._adjust_bank_balance_unlocked(default_bank_id, "expense", pay_amount, 1)

    def _read_debts_unlocked(self) -> list[dict[str, object]]:
        self._ensure_file(self.debt_path, DEBT_CSV_HEADERS)
        rows: list[dict[str, object]] = []
        with self.debt_path.open("r", newline="", encoding="utf-8-sig") as fh:
            reader = csv.DictReader(fh)
            for raw in reader:
                normalized = self._normalize_debt_row(raw)
                if normalized is not None:
                    rows.append(normalized)
        return rows

    def _write_debts_unlocked(self, rows: list[dict[str, object]]) -> None:
        records = [
            {
                "id": row["id"],
                "name": row["name"],
                "lender": row["lender"],
                "total_due": f"{float(row['total_due']):.2f}",
                "roi": f"{float(row['roi']):.2f}",
                "remaining_months": int(row["remaining_months"]),
                "emi_amount": f"{float(row['emi_amount']):.2f}",
                "notes": row["notes"],
            }
            for row in rows
        ]
        self._atomic_write_csv(self.debt_path, DEBT_CSV_HEADERS, records)

    def _read_debt_payments_unlocked(self) -> list[dict[str, object]]:
        self._ensure_file(self.debt_payments_path, DEBT_PAYMENT_CSV_HEADERS)
        rows: list[dict[str, object]] = []
        with self.debt_payments_path.open("r", newline="", encoding="utf-8-sig") as fh:
            reader = csv.DictReader(fh)
            for raw in reader:
                debt_id = (raw.get("debt_id") or "").strip()
                if not debt_id:
                    continue
                try:
                    amount = round(float((raw.get("amount") or "0").strip()), 2)
                except ValueError:
                    continue
                if not math.isfinite(amount) or amount <= 0:
                    continue
                rows.append(
                    {
                        "id": (raw.get("id") or "").strip() or uuid.uuid4().hex[:8],
                        "debt_id": debt_id,
                        "date": (raw.get("date") or "").strip() or dt_date.today().isoformat(),
                        "amount": amount,
                        "notes": (raw.get("notes") or "").strip(),
                    }
                )
        rows.sort(key=lambda r: (str(r["date"]), str(r["id"])), reverse=True)
        return rows

    def _write_debt_payments_unlocked(self, rows: list[dict[str, object]]) -> None:
        records = [
            {
                "id": row["id"],
                "debt_id": row["debt_id"],
                "date": row["date"],
                "amount": f"{float(row['amount']):.2f}",
                "notes": row["notes"],
            }
            for row in rows
        ]
        self._atomic_write_csv(
            self.debt_payments_path, DEBT_PAYMENT_CSV_HEADERS, records
        )

    def _debts_summary_unlocked(
        self,
        debts: list[dict[str, object]],
        payments: list[dict[str, object]] | None = None,
    ) -> dict[str, object]:
        if payments is None:
            payments = self._read_debt_payments_unlocked()
        by_debt: dict[str, list[dict[str, object]]] = {}
        for p in payments:
            by_debt.setdefault(str(p["debt_id"]), []).append(p)

        enriched_debts = [
            {**d, "payments": by_debt.get(str(d["id"]), [])} for d in debts
        ]
        total_due = round(sum(float(d["total_due"]) for d in debts), 2)
        total_emi = round(sum(float(d["emi_amount"]) for d in debts), 2)
        total_monthly_interest = round(
            sum(float(d["total_due"]) * (float(d["roi"]) / 12.0 / 100.0) for d in debts),
            2,
        )
        weighted_roi = (
            round(
                sum(float(d["total_due"]) * float(d["roi"]) for d in debts) / total_due,
                2,
            )
            if total_due > 0
            else 0.0
        )
        return {
            "debts": enriched_debts,
            "loan_count": len(debts),
            "total_due": total_due,
            "total_emi": total_emi,
            "total_monthly_interest": total_monthly_interest,
            "weighted_roi": weighted_roi,
        }

    def get_debts(self) -> dict[str, object]:
        with self._lock:
            debts = self._read_debts_unlocked()
            return self._debts_summary_unlocked(debts)

    def add_debt(self, payload: dict[str, object]) -> dict[str, object]:
        name = str(payload.get("name", "")).strip()
        if not name:
            raise ValueError("Loan name is required.")
        total_due = self._parse_finite_float(
            payload.get("total_due", ""), "Total amount due"
        )
        if total_due <= 0:
            raise ValueError("Total amount due must be greater than zero.")

        roi = self._parse_finite_float(payload.get("roi", ""), "ROI (%)")
        if roi < 0 or roi > 100:
            raise ValueError("ROI (%) must be between 0 and 100.")

        remaining_months, emi_amount = self._resolve_debt_terms(
            total_due,
            roi,
            str(payload.get("remaining_months", "")).strip(),
            str(payload.get("emi_amount", "")).strip(),
        )

        monthly_interest = round(total_due * (roi / 12.0 / 100.0), 2)
        with self._lock:
            debts = self._read_debts_unlocked()
            loan: dict[str, object] = {
                "id": self._unique_id({str(d["id"]) for d in debts}),
                "name": name,
                "lender": str(payload.get("lender", "")).strip(),
                "total_due": total_due,
                "roi": roi,
                "remaining_months": remaining_months,
                "emi_amount": emi_amount,
                "monthly_interest": monthly_interest,
                "emi_warning": total_due > 0 and emi_amount > 0 and emi_amount <= monthly_interest,
                "notes": str(payload.get("notes", "")).strip(),
            }
            debts.insert(0, loan)
            self._write_debts_unlocked(debts)
            return {
                "debt": loan,
                **self._debts_summary_unlocked(debts),
            }

    def update_debt(self, debt_id: str, payload: dict[str, object]) -> dict[str, object]:
        name = str(payload.get("name", "")).strip()
        if not name:
            raise ValueError("Loan name is required.")
        total_due = self._parse_finite_float(
            payload.get("total_due", ""), "Total amount due"
        )
        if total_due < 0:
            raise ValueError("Total amount due cannot be negative.")

        roi = self._parse_finite_float(payload.get("roi", ""), "ROI (%)")
        if roi < 0 or roi > 100:
            raise ValueError("ROI (%) must be between 0 and 100.")

        if total_due == 0:
            remaining_months = 0
            emi_amount = 0.0
            monthly_interest = 0.0
        else:
            remaining_months, emi_amount = self._resolve_debt_terms(
                total_due,
                roi,
                str(payload.get("remaining_months", "")).strip(),
                str(payload.get("emi_amount", "")).strip(),
            )
            monthly_interest = round(total_due * (roi / 12.0 / 100.0), 2)

        with self._lock:
            debts = self._read_debts_unlocked()
            target = next((d for d in debts if str(d["id"]) == debt_id), None)
            if target is None:
                raise LookupError("Loan not found.")
            target["name"] = name
            target["lender"] = str(payload.get("lender", "")).strip()
            target["total_due"] = total_due
            target["roi"] = roi
            target["remaining_months"] = remaining_months
            target["emi_amount"] = emi_amount
            target["monthly_interest"] = monthly_interest
            target["emi_warning"] = (
                total_due > 0 and emi_amount > 0 and emi_amount <= monthly_interest
            )
            target["notes"] = str(payload.get("notes", "")).strip()
            self._write_debts_unlocked(debts)
            return {
                "debt": target,
                **self._debts_summary_unlocked(debts),
            }

    def add_debt_payment(self, debt_id: str, payload: dict[str, object]) -> dict[str, object]:
        amount = self._parse_finite_float(payload.get("amount", ""), "Payment amount")
        if amount <= 0:
            raise ValueError("Payment amount must be greater than zero.")

        pay_date = self._validate_date(payload.get("date", ""), "Date")
        notes = str(payload.get("notes", "")).strip() or "Principal payment"

        with self._lock:
            debts = self._read_debts_unlocked()
            target = next((d for d in debts if str(d["id"]) == debt_id), None)
            if target is None:
                raise LookupError("Loan not found.")
            current_due = float(target["total_due"])
            if current_due <= 0:
                raise ValueError("This loan is already paid off.")
            if amount > current_due:
                raise ValueError(
                    f"Payment cannot exceed remaining principal due (₹{current_due:,.2f})."
                )

            new_due = round(current_due - amount, 2)
            new_interest = round(new_due * (float(target["roi"]) / 12.0 / 100.0), 2)
            target["total_due"] = new_due
            target["monthly_interest"] = new_interest
            if new_due == 0:
                target["emi_amount"] = 0.0
                target["remaining_months"] = 0
            target["emi_warning"] = (
                new_due > 0
                and float(target["emi_amount"]) > 0
                and float(target["emi_amount"]) <= new_interest
            )

            payments = self._read_debt_payments_unlocked()
            payment: dict[str, object] = {
                "id": self._unique_id({str(p["id"]) for p in payments}),
                "debt_id": str(target["id"]),
                "date": pay_date,
                "amount": amount,
                "notes": notes,
            }
            payments.append(payment)
            payments.sort(key=lambda r: (str(r["date"]), str(r["id"])), reverse=True)

            snap = self._snapshot_files(
                [
                    self.debt_path,
                    self.debt_payments_path,
                    self.csv_path,
                    self.deleted_path,
                    self.assets_path,
                ]
            )
            try:
                self._write_debts_unlocked(debts)
                self._write_debt_payments_unlocked(payments)
                self._add_debt_payment_transaction_unlocked(target, payment)
                if new_due == 0:
                    current_key = f"{dt_date.today().year:04d}-{dt_date.today().month:02d}"
                    self._remove_debt_emi_transactions_unlocked(
                        str(target["id"]), only_after_month=current_key
                    )
            except Exception:
                self._restore_files(snap)
                raise
            return {
                "payment": payment,
                "debt": target,
                **self._debts_summary_unlocked(debts, payments),
            }

    def delete_debt_payment(self, payment_id: str) -> dict[str, object]:
        with self._lock:
            payments = self._read_debt_payments_unlocked()
            removed = next((p for p in payments if str(p["id"]) == payment_id), None)
            if removed is None:
                raise LookupError("Payment transaction not found.")
            kept_payments = [p for p in payments if str(p["id"]) != payment_id]

            debts = self._read_debts_unlocked()
            target = next((d for d in debts if str(d["id"]) == str(removed["debt_id"])), None)
            reset_tenure = False
            if target is not None:
                restored_due = round(float(target["total_due"]) + float(removed["amount"]), 2)
                restored_interest = round(
                    restored_due * (float(target["roi"]) / 12.0 / 100.0), 2
                )
                target["total_due"] = restored_due
                target["monthly_interest"] = restored_interest
                if int(target["remaining_months"]) == 0 and restored_due > 0:
                    target["remaining_months"] = DEFAULT_REMAINING_MONTHS
                    reset_tenure = True
                if float(target["emi_amount"]) == 0 and restored_due > 0:
                    target["emi_amount"] = self.compute_emi(
                        restored_due, float(target["roi"]), int(target["remaining_months"])
                    )
                target["emi_warning"] = (
                    restored_due > 0
                    and float(target["emi_amount"]) > 0
                    and float(target["emi_amount"]) <= restored_interest
                )

            snap = self._snapshot_files(
                [
                    self.debt_path,
                    self.debt_payments_path,
                    self.csv_path,
                    self.deleted_path,
                    self.assets_path,
                ]
            )
            try:
                if target is not None:
                    self._write_debts_unlocked(debts)
                self._write_debt_payments_unlocked(kept_payments)
                self._remove_debt_emi_transactions_unlocked("", payment_ids={payment_id})
            except Exception:
                self._restore_files(snap)
                raise
            return {
                "removed_payment": removed,
                "reset_tenure": reset_tenure,
                **self._debts_summary_unlocked(debts, kept_payments),
            }

    def delete_debt(self, debt_id: str) -> dict[str, object]:
        with self._lock:
            debts = self._read_debts_unlocked()
            kept = [d for d in debts if str(d["id"]) != debt_id]
            if len(kept) == len(debts):
                raise LookupError("Loan not found.")
            payments = self._read_debt_payments_unlocked()
            removed_payment_ids = {
                str(p["id"]) for p in payments if str(p["debt_id"]) == debt_id
            }
            kept_payments = [p for p in payments if str(p["debt_id"]) != debt_id]
            snap = self._snapshot_files(
                [
                    self.debt_path,
                    self.debt_payments_path,
                    self.csv_path,
                    self.deleted_path,
                    self.assets_path,
                ]
            )
            try:
                self._write_debts_unlocked(kept)
                self._write_debt_payments_unlocked(kept_payments)
                self._remove_debt_emi_transactions_unlocked(
                    debt_id, payment_ids=removed_payment_ids
                )
            except Exception:
                self._restore_files(snap)
                raise
            return self._debts_summary_unlocked(kept, kept_payments)

    def _normalize_asset_row(self, raw: dict[str, str]) -> dict[str, object] | None:
        section = (raw.get("section") or "").strip().lower()
        if section not in ("bank", "asset"):
            return None
        name = (raw.get("name") or "").strip()
        if not name:
            return None
        try:
            amount = round(float((raw.get("amount") or "0").strip()), 2)
        except ValueError:
            return None
        if not math.isfinite(amount):
            return None
        if section == "asset" and amount < 0:
            amount = 0.0

        default_cat = "Savings" if section == "bank" else "Fixed Deposit"
        is_default_raw = (raw.get("is_default") or "").strip().lower()
        is_default = section == "bank" and is_default_raw in ("true", "1", "yes")
        return {
            "id": (raw.get("id") or "").strip() or uuid.uuid4().hex[:8],
            "section": section,
            "category": (raw.get("category") or default_cat).strip() or default_cat,
            "name": name,
            "institution": (raw.get("institution") or "").strip(),
            "amount": amount,
            "notes": (raw.get("notes") or "").strip(),
            "is_default": is_default,
        }

    def _read_assets_unlocked(self) -> list[dict[str, object]]:
        self._ensure_file(self.assets_path, ASSET_CSV_HEADERS)
        rows: list[dict[str, object]] = []
        with self.assets_path.open("r", newline="", encoding="utf-8-sig") as fh:
            reader = csv.DictReader(fh)
            for raw in reader:
                normalized = self._normalize_asset_row(raw)
                if normalized is not None:
                    rows.append(normalized)
        return rows

    def _write_assets_unlocked(self, rows: list[dict[str, object]]) -> None:
        records = [
            {
                "id": row["id"],
                "section": row["section"],
                "category": row["category"],
                "name": row["name"],
                "institution": row["institution"],
                "amount": f"{float(row['amount']):.2f}",
                "notes": row["notes"],
                "is_default": "true" if row.get("is_default") else "false",
            }
            for row in rows
        ]
        self._atomic_write_csv(self.assets_path, ASSET_CSV_HEADERS, records)

    def _assets_summary_unlocked(
        self, items: list[dict[str, object]]
    ) -> dict[str, object]:
        bank_accounts = sorted(
            (i for i in items if i["section"] == "bank"),
            key=lambda i: not bool(i.get("is_default")),
        )
        investments = [i for i in items if i["section"] == "asset"]
        default_account_id = next(
            (str(i["id"]) for i in bank_accounts if i.get("is_default")), ""
        )
        bank_total = round(sum(float(i["amount"]) for i in bank_accounts), 2)
        investments_total = round(sum(float(i["amount"]) for i in investments), 2)
        total_assets = round(bank_total + investments_total, 2)
        debts = self._read_debts_unlocked()
        total_debt = round(sum(float(d["total_due"]) for d in debts), 2)
        return {
            "bank_accounts": bank_accounts,
            "investments": investments,
            "default_account_id": default_account_id,
            "bank_count": len(bank_accounts),
            "investment_count": len(investments),
            "bank_total": bank_total,
            "investments_total": investments_total,
            "total_assets": total_assets,
            "total_debt": total_debt,
            "net_worth": round(total_assets - total_debt, 2),
        }

    def get_assets(self) -> dict[str, object]:
        with self._lock:
            items = self._read_assets_unlocked()
            return self._assets_summary_unlocked(items)

    def _validate_asset_payload(self, payload: dict[str, object]) -> dict[str, object]:
        section = str(payload.get("section", "")).strip().lower()
        if section not in ("bank", "asset"):
            raise ValueError("Section must be 'bank' or 'asset'.")
        name = str(payload.get("name", "")).strip()
        if not name:
            raise ValueError(
                "Account name is required." if section == "bank" else "Asset name is required."
            )
        amount = self._parse_finite_float(
            payload.get("amount", ""),
            "Balance" if section == "bank" else "Current value",
        )
        if section == "asset" and amount < 0:
            raise ValueError("Asset value cannot be negative.")
        default_cat = "Savings" if section == "bank" else "Other"
        category = str(payload.get("category", "")).strip() or default_cat
        institution = str(payload.get("institution", "")).strip()
        notes = str(payload.get("notes", "")).strip()
        is_default_raw = payload.get("is_default", False)
        is_default = section == "bank" and (
            is_default_raw is True
            or str(is_default_raw).strip().lower() in ("true", "1", "yes", "on")
        )
        return {
            "section": section,
            "category": category,
            "name": name,
            "institution": institution,
            "amount": amount,
            "notes": notes,
            "is_default": is_default,
        }

    def add_asset(self, payload: dict[str, object]) -> dict[str, object]:
        fields = self._validate_asset_payload(payload)
        item: dict[str, object] = {"id": uuid.uuid4().hex[:8], **fields}
        with self._lock:
            items = self._read_assets_unlocked()
            if fields["is_default"]:
                for existing in items:
                    if existing["section"] == "bank":
                        existing["is_default"] = False
            items.insert(0, item)
            self._write_assets_unlocked(items)
            return {"asset": item, **self._assets_summary_unlocked(items)}

    def update_asset(self, asset_id: str, payload: dict[str, object]) -> dict[str, object]:
        fields = self._validate_asset_payload(payload)
        with self._lock:
            items = self._read_assets_unlocked()
            target = next((i for i in items if str(i["id"]) == asset_id), None)
            if target is None:
                raise LookupError("Asset entry not found.")
            if fields["is_default"]:
                for existing in items:
                    if existing["section"] == "bank" and str(existing["id"]) != asset_id:
                        existing["is_default"] = False
            target.update(fields)
            self._write_assets_unlocked(items)
            return {"asset": target, **self._assets_summary_unlocked(items)}

    def delete_asset(self, asset_id: str) -> dict[str, object]:
        with self._lock:
            items = self._read_assets_unlocked()
            removed = next((i for i in items if str(i["id"]) == asset_id), None)
            if removed is None:
                raise LookupError("Asset entry not found.")
            kept = [i for i in items if str(i["id"]) != asset_id]
            cleared_fixed_count = 0
            snap = self._snapshot_files([self.assets_path, self.fixed_path])
            try:
                self._write_assets_unlocked(kept)
                if removed["section"] == "bank":
                    fixed_items = self._read_fixed_unlocked()
                    changed = False
                    for fi in fixed_items:
                        if str(fi.get("account_id") or "") == asset_id:
                            fi["account_id"] = ""
                            changed = True
                            cleared_fixed_count += 1
                    if changed:
                        self._write_fixed_unlocked(fixed_items)
            except Exception:
                self._restore_files(snap)
                raise
            return {
                "cleared_fixed_count": cleared_fixed_count,
                **self._assets_summary_unlocked(kept),
            }

    def _normalize_fixed_row(self, raw: dict[str, str]) -> dict[str, object] | None:
        name = (raw.get("name") or "").strip()
        if not name:
            return None
        try:
            amount = round(float((raw.get("amount") or "0").strip()), 2)
        except ValueError:
            return None
        if not math.isfinite(amount) or amount <= 0:
            return None
        try:
            due_day = int(float((raw.get("due_day") or "1").strip()))
        except ValueError:
            due_day = 1
        due_day = max(1, min(31, due_day))
        return {
            "id": (raw.get("id") or "").strip() or uuid.uuid4().hex[:8],
            "name": name,
            "category": (raw.get("category") or "Bills").strip() or "Bills",
            "amount": amount,
            "due_day": due_day,
            "account_id": (raw.get("account_id") or "").strip(),
            "notes": (raw.get("notes") or "").strip(),
        }

    def _read_fixed_unlocked(self) -> list[dict[str, object]]:
        self._ensure_file(self.fixed_path, FIXED_CSV_HEADERS)
        rows: list[dict[str, object]] = []
        with self.fixed_path.open("r", newline="", encoding="utf-8-sig") as fh:
            reader = csv.DictReader(fh)
            for raw in reader:
                normalized = self._normalize_fixed_row(raw)
                if normalized is not None:
                    rows.append(normalized)
        rows.sort(key=lambda r: (int(r["due_day"]), str(r["name"]).lower()))
        return rows

    def _write_fixed_unlocked(self, rows: list[dict[str, object]]) -> None:
        records = [
            {
                "id": row["id"],
                "name": row["name"],
                "category": row["category"],
                "amount": f"{float(row['amount']):.2f}",
                "due_day": int(row["due_day"]),
                "account_id": str(row.get("account_id") or ""),
                "notes": str(row.get("notes") or ""),
            }
            for row in rows
        ]
        self._atomic_write_csv(self.fixed_path, FIXED_CSV_HEADERS, records)

    def _read_fixed_completions_unlocked(self) -> list[dict[str, object]]:
        self._ensure_file(self.fixed_completions_path, FIXED_COMPLETION_CSV_HEADERS)
        rows: list[dict[str, object]] = []
        with self.fixed_completions_path.open("r", newline="", encoding="utf-8-sig") as fh:
            reader = csv.DictReader(fh)
            for raw in reader:
                fixed_id = (raw.get("fixed_id") or "").strip()
                month = (raw.get("month") or "").strip()
                if not fixed_id or not re.fullmatch(r"\d{4}-\d{2}", month):
                    continue
                try:
                    amount = round(float((raw.get("amount") or "0").strip()), 2)
                except ValueError:
                    continue
                if not math.isfinite(amount) or amount <= 0:
                    continue
                rows.append(
                    {
                        "id": (raw.get("id") or "").strip() or uuid.uuid4().hex[:8],
                        "fixed_id": fixed_id,
                        "month": month,
                        "date": (raw.get("date") or "").strip() or f"{month}-01",
                        "amount": amount,
                        "expense_id": (raw.get("expense_id") or "").strip(),
                    }
                )
        return rows

    def _write_fixed_completions_unlocked(self, rows: list[dict[str, object]]) -> None:
        records = [
            {
                "id": row["id"],
                "fixed_id": row["fixed_id"],
                "month": row["month"],
                "date": row["date"],
                "amount": f"{float(row['amount']):.2f}",
                "expense_id": row.get("expense_id", ""),
            }
            for row in rows
        ]
        self._atomic_write_csv(
            self.fixed_completions_path, FIXED_COMPLETION_CSV_HEADERS, records
        )

    @staticmethod
    def _validate_month_key(month_raw: object) -> str:
        key = str(month_raw if month_raw is not None else "").strip()
        if not key:
            today = dt_date.today()
            return f"{today.year:04d}-{today.month:02d}"
        if not re.fullmatch(r"\d{4}-\d{2}", key):
            raise ValueError("Month must be in YYYY-MM format.")
        month_num = int(key[5:7])
        if month_num < 1 or month_num > 12:
            raise ValueError("Month must be between 01 and 12.")
        return key

    def _fixed_summary_unlocked(
        self,
        month_key: str,
        items: list[dict[str, object]] | None = None,
        completions: list[dict[str, object]] | None = None,
    ) -> dict[str, object]:
        if items is None:
            items = self._read_fixed_unlocked()
        if completions is None:
            completions = self._read_fixed_completions_unlocked()
        assets = self._read_assets_unlocked()
        bank_accounts = sorted(
            (a for a in assets if a["section"] == "bank"),
            key=lambda a: not bool(a.get("is_default")),
        )
        default_account_id = self._get_default_bank_id_unlocked(assets)

        month_map = {
            str(c["fixed_id"]): c
            for c in completions
            if str(c["month"]) == month_key
        }

        enriched: list[dict[str, object]] = []
        total_monthly = 0.0
        completed_total = 0.0
        pending_total = 0.0
        completed_count = 0

        for item in items:
            comp = month_map.get(str(item["id"]))
            total_monthly += float(item["amount"])
            if comp is not None:
                completed_count += 1
                completed_total += float(comp["amount"])
            else:
                pending_total += float(item["amount"])
            enriched.append(
                {
                    **item,
                    "completed": comp is not None,
                    "completion": comp,
                }
            )

        return {
            "month": month_key,
            "items": enriched,
            "total_count": len(items),
            "completed_count": completed_count,
            "pending_count": len(items) - completed_count,
            "total_monthly": round(total_monthly, 2),
            "completed_total": round(completed_total, 2),
            "pending_total": round(pending_total, 2),
            "bank_accounts": bank_accounts,
            "default_account_id": default_account_id,
        }

    def get_fixed(self, month_raw: object = "") -> dict[str, object]:
        month_key = self._validate_month_key(month_raw)
        with self._lock:
            return self._fixed_summary_unlocked(month_key)

    def _validate_fixed_payload_unlocked(
        self, payload: dict[str, object], assets: list[dict[str, object]]
    ) -> dict[str, object]:
        name = str(payload.get("name", "")).strip()
        if not name:
            raise ValueError("Expense name is required.")
        amount = self._parse_finite_float(payload.get("amount", ""), "Amount")
        if amount <= 0:
            raise ValueError("Amount must be greater than zero.")
        due_raw = str(payload.get("due_day", "")).strip()
        if due_raw:
            due_day = self._parse_int_field(due_raw, "Due day")
            if due_day < 1 or due_day > 31:
                raise ValueError("Due day must be between 1 and 31.")
        else:
            due_day = 1
        category = str(payload.get("category", "")).strip() or "Bills"
        raw_acct = str(payload.get("account_id", "")).strip()
        if raw_acct:
            account_id = self._resolve_tx_account_id_unlocked(raw_acct, assets)
        else:
            account_id = ""
        notes = str(payload.get("notes", "")).strip()
        return {
            "name": name,
            "category": category,
            "amount": amount,
            "due_day": due_day,
            "account_id": account_id,
            "notes": notes,
        }

    def add_fixed(
        self, payload: dict[str, object], month_raw: object = ""
    ) -> dict[str, object]:
        month_key = self._validate_month_key(month_raw or payload.get("month", ""))
        with self._lock:
            assets = self._read_assets_unlocked()
            fields = self._validate_fixed_payload_unlocked(payload, assets)
            item: dict[str, object] = {"id": uuid.uuid4().hex[:8], **fields}
            items = self._read_fixed_unlocked()
            items.append(item)
            self._write_fixed_unlocked(items)
            return {"fixed": item, **self._fixed_summary_unlocked(month_key, items)}

    def update_fixed(
        self, fixed_id: str, payload: dict[str, object], month_raw: object = ""
    ) -> dict[str, object]:
        month_key = self._validate_month_key(month_raw or payload.get("month", ""))
        with self._lock:
            assets = self._read_assets_unlocked()
            fields = self._validate_fixed_payload_unlocked(payload, assets)
            items = self._read_fixed_unlocked()
            target = next((i for i in items if str(i["id"]) == fixed_id), None)
            if target is None:
                raise LookupError("Fixed expense not found.")
            target.update(fields)
            self._write_fixed_unlocked(items)
            return {"fixed": target, **self._fixed_summary_unlocked(month_key, items)}

    def delete_fixed(self, fixed_id: str, month_raw: object = "") -> dict[str, object]:
        month_key = self._validate_month_key(month_raw)
        with self._lock:
            items = self._read_fixed_unlocked()
            kept = [i for i in items if str(i["id"]) != fixed_id]
            if len(kept) == len(items):
                raise LookupError("Fixed expense not found.")
            completions = self._read_fixed_completions_unlocked()
            kept_comp = [c for c in completions if str(c["fixed_id"]) != fixed_id]
            self._write_fixed_unlocked(kept)
            if len(kept_comp) != len(completions):
                self._write_fixed_completions_unlocked(kept_comp)
            return self._fixed_summary_unlocked(month_key, kept, kept_comp)

    def complete_fixed(
        self, fixed_id: str, payload: dict[str, object]
    ) -> dict[str, object]:
        month_key = self._validate_month_key(payload.get("month", ""))
        with self._lock:
            items = self._read_fixed_unlocked()
            target = next((i for i in items if str(i["id"]) == fixed_id), None)
            if target is None:
                raise LookupError("Fixed expense not found.")
            completions = self._read_fixed_completions_unlocked()
            if any(
                str(c["fixed_id"]) == fixed_id and str(c["month"]) == month_key
                for c in completions
            ):
                raise ValueError("Already marked as completed for this month.")

            raw_date = str(payload.get("date", "")).strip()
            if raw_date:
                tx_date = self._validate_date(raw_date, "Date")
                if not tx_date.startswith(f"{month_key}-"):
                    raise ValueError(f"Date must fall within {month_key}.")
            else:
                today = dt_date.today()
                today_key = f"{today.year:04d}-{today.month:02d}"
                if month_key == today_key:
                    tx_date = today.isoformat()
                else:
                    year_num = int(month_key[:4])
                    month_num = int(month_key[5:7])
                    last_day = calendar.monthrange(year_num, month_num)[1]
                    tx_date = dt_date(
                        year_num, month_num, min(int(target["due_day"]), last_day)
                    ).isoformat()

            assets = self._read_assets_unlocked()
            acct_override = str(payload.get("account_id", "")).strip()
            raw_acct = acct_override or str(target.get("account_id") or "")
            if (
                not acct_override
                and raw_acct
                and raw_acct.lower() != "cash"
                and not any(a["section"] == "bank" and str(a["id"]) == raw_acct for a in assets)
            ):
                raise ValueError(
                    "The linked bank account was deleted. Edit this fixed expense to pick another account."
                )
            account_id = self._resolve_tx_account_id_unlocked(raw_acct, assets)

            expense_id = f"fixed_{fixed_id}_{month_key}"
            amount = round(float(target["amount"]), 2)
            expense_record: dict[str, object] = {
                "id": expense_id,
                "date": tx_date,
                "type": "expense",
                "category": str(target["category"]),
                "description": str(target["name"]),
                "amount": amount,
                "account_id": account_id,
            }
            rows = self._read_rows_unlocked()
            rows = [r for r in rows if str(r["id"]) != expense_id]
            rows.append(expense_record)

            completion: dict[str, object] = {
                "id": self._unique_id({str(c["id"]) for c in completions}),
                "fixed_id": fixed_id,
                "month": month_key,
                "date": tx_date,
                "amount": amount,
                "expense_id": expense_id,
            }
            completions.append(completion)
            snap = self._snapshot_files(
                [self.csv_path, self.assets_path, self.fixed_completions_path]
            )
            try:
                self._write_rows_unlocked(rows)
                self._adjust_bank_balance_unlocked(account_id, "expense", amount, 1)
                self._write_fixed_completions_unlocked(completions)
            except Exception:
                self._restore_files(snap)
                raise
            return {
                "completion": completion,
                "transaction": expense_record,
                **self._fixed_summary_unlocked(month_key, items, completions),
            }

    def uncomplete_fixed(
        self, fixed_id: str, payload: dict[str, object]
    ) -> dict[str, object]:
        month_key = self._validate_month_key(payload.get("month", ""))
        with self._lock:
            completions = self._read_fixed_completions_unlocked()
            removed = next(
                (
                    c
                    for c in completions
                    if str(c["fixed_id"]) == fixed_id and str(c["month"]) == month_key
                ),
                None,
            )
            if removed is None:
                raise LookupError("Completion record not found for this month.")
            kept_comp = [c for c in completions if c is not removed]

            expense_id = str(removed.get("expense_id") or f"fixed_{fixed_id}_{month_key}")
            rows = self._read_rows_unlocked()
            kept_rows: list[dict[str, object]] = []
            removed_tx: list[dict[str, object]] = []
            for r in rows:
                if str(r["id"]) == expense_id:
                    removed_tx.append(r)
                else:
                    kept_rows.append(r)

            deleted_rows = self._read_deleted_unlocked()
            kept_deleted = [r for r in deleted_rows if str(r["id"]) != expense_id]

            snap = self._snapshot_files(
                [
                    self.fixed_completions_path,
                    self.csv_path,
                    self.deleted_path,
                    self.assets_path,
                ]
            )
            try:
                self._write_fixed_completions_unlocked(kept_comp)
                if removed_tx:
                    self._write_rows_unlocked(kept_rows)
                    for r in removed_tx:
                        self._adjust_bank_balance_unlocked(
                            str(r.get("account_id") or ""),
                            str(r["type"]),
                            float(r["amount"]),
                            -1,
                        )
                if len(kept_deleted) != len(deleted_rows):
                    self._write_deleted_unlocked(kept_deleted)
            except Exception:
                self._restore_files(snap)
                raise

            items = self._read_fixed_unlocked()
            return self._fixed_summary_unlocked(month_key, items, kept_comp)

    def _read_profile_unlocked(self) -> dict[str, str]:
        self._ensure_file(self.profile_path, PROFILE_CSV_HEADERS)
        with self.profile_path.open("r", newline="", encoding="utf-8-sig") as fh:
            reader = csv.DictReader(fh)
            for raw in reader:
                name = (raw.get("name") or "").strip()
                updated_at = (raw.get("updated_at") or "").strip()
                if name:
                    return {"name": name, "updated_at": updated_at}
        return {"name": "", "updated_at": ""}

    def get_profile(self) -> dict[str, str]:
        with self._lock:
            return self._read_profile_unlocked()

    def update_profile(self, payload: dict[str, object]) -> dict[str, str]:
        name = str(payload.get("name", "")).strip()
        if not name:
            raise ValueError("User name is required.")
        if len(name) > 80:
            raise ValueError("User name must be 80 characters or fewer.")
        updated_at = self._now_iso()
        record = {"id": "default", "name": name, "updated_at": updated_at}
        with self._lock:
            self._atomic_write_csv(self.profile_path, PROFILE_CSV_HEADERS, [record])
        return {"name": name, "updated_at": updated_at}

    def read_raw_bytes(self) -> bytes:
        with self._lock:
            self._ensure_file(self.csv_path)
            return self.csv_path.read_bytes()


def make_handler(store: CSVStore):
    class TrackerHandler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args) -> None:
            print(f"[{self.log_date_time_string()}] {format % args}")

        def _send_json(self, status: int, data: dict[str, object]) -> None:
            body = json.dumps(data).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _read_json_body(self) -> dict[str, object]:
            raw_length = self.headers.get("Content-Length", "0").strip()
            try:
                length = int(raw_length)
            except ValueError as exc:
                raise ValueError("Invalid Content-Length header.") from exc
            if length < 0:
                raise ValueError("Invalid Content-Length header.")
            if length > MAX_JSON_BODY_BYTES:
                raise ValueError("Request body is too large.")
            raw = self.rfile.read(length) if length > 0 else b"{}"
            data = json.loads(
                raw.decode("utf-8"), parse_constant=_reject_json_constant
            )
            if not isinstance(data, dict):
                raise ValueError("JSON payload must be an object.")
            return data

        def _serve_static(self, rel_path: str) -> None:
            static_root = STATIC_DIR.resolve()
            target = (static_root / rel_path).resolve()
            if not target.is_relative_to(static_root) or not target.is_file():
                self.send_error(404, "Not found")
                return
            mime_type, _ = mimetypes.guess_type(str(target))
            content = target.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", mime_type or "application/octet-stream")
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path

            try:
                if path == "/api/transactions":
                    self._send_json(200, store.get_summary())
                    return

                if path == "/api/wishlist":
                    self._send_json(200, store.get_wishlist())
                    return

                if path == "/api/debts":
                    self._send_json(200, store.get_debts())
                    return

                if path == "/api/assets":
                    self._send_json(200, store.get_assets())
                    return

                if path == "/api/profile":
                    self._send_json(200, store.get_profile())
                    return

                if path == "/api/fixed":
                    qs = parse_qs(parsed.query)
                    month_param = qs.get("month", [""])[0]
                    try:
                        self._send_json(200, store.get_fixed(month_param))
                    except ValueError as exc:
                        self._send_json(400, {"error": str(exc)})
                    return

                if path == "/api/export":
                    content = store.read_raw_bytes()
                    self.send_response(200)
                    self.send_header("Content-Type", "text/csv; charset=utf-8")
                    self.send_header(
                        "Content-Disposition",
                        f'attachment; filename="{store.csv_path.name}"',
                    )
                    self.send_header("Content-Length", str(len(content)))
                    self.end_headers()
                    self.wfile.write(content)
                    return

                if path == "/" or path == "":
                    self._serve_static("index.html")
                    return

                self._serve_static(path.lstrip("/"))
            except (OSError, csv.Error) as exc:
                self._send_json(500, {"error": f"File error: {exc}"})
                return

        def do_POST(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path

            try:
                if path == "/api/transactions":
                    payload = self._read_json_body()
                    record = store.add(payload)
                    self._send_json(201, {"transaction": record, **store.get_summary()})
                    return

                if path == "/api/profile":
                    payload = self._read_json_body()
                    result = store.update_profile(payload)
                    self._send_json(200, result)
                    return

                if path == "/api/transactions/undo":
                    restored = store.undo_delete()
                    if restored is None:
                        self._send_json(404, {"error": "No deleted entries to undo."})
                        return
                    self._send_json(200, {"restored": restored, **store.get_summary()})
                    return

                if path.startswith("/api/transactions/restore/"):
                    tx_id = unquote(path.removeprefix("/api/transactions/restore/")).strip()
                    if not tx_id:
                        self._send_json(400, {"error": "Transaction ID is required."})
                        return
                    restored = store.restore_deleted(tx_id)
                    if restored is None:
                        self._send_json(404, {"error": "Deleted entry not found."})
                        return
                    self._send_json(200, {"restored": restored, **store.get_summary()})
                    return

                if path == "/api/wishlist":
                    payload = self._read_json_body()
                    result = store.add_wishlist_item(payload)
                    self._send_json(201, result)
                    return

                if path.startswith("/api/wishlist/purchase/"):
                    item_id = unquote(path.removeprefix("/api/wishlist/purchase/")).strip()
                    if not item_id:
                        self._send_json(400, {"error": "Wishlist item ID is required."})
                        return
                    payload = self._read_json_body()
                    tx_date = str(payload.get("date", "")).strip() or None
                    try:
                        result = store.purchase_wishlist_item(item_id, tx_date)
                    except LookupError as exc:
                        self._send_json(404, {"error": str(exc)})
                        return
                    self._send_json(200, result)
                    return

                if path == "/api/debts":
                    payload = self._read_json_body()
                    result = store.add_debt(payload)
                    self._send_json(201, result)
                    return

                if path == "/api/assets":
                    payload = self._read_json_body()
                    result = store.add_asset(payload)
                    self._send_json(201, result)
                    return

                if path.startswith("/api/assets/update/"):
                    asset_id = unquote(path.removeprefix("/api/assets/update/")).strip()
                    if not asset_id:
                        self._send_json(400, {"error": "Asset ID is required."})
                        return
                    payload = self._read_json_body()
                    try:
                        result = store.update_asset(asset_id, payload)
                    except LookupError as exc:
                        self._send_json(404, {"error": str(exc)})
                        return
                    self._send_json(200, result)
                    return

                if path == "/api/fixed":
                    payload = self._read_json_body()
                    result = store.add_fixed(payload)
                    self._send_json(201, result)
                    return

                if path.startswith("/api/fixed/update/"):
                    fixed_id = unquote(path.removeprefix("/api/fixed/update/")).strip()
                    if not fixed_id:
                        self._send_json(400, {"error": "Fixed expense ID is required."})
                        return
                    payload = self._read_json_body()
                    try:
                        result = store.update_fixed(fixed_id, payload)
                    except LookupError as exc:
                        self._send_json(404, {"error": str(exc)})
                        return
                    self._send_json(200, result)
                    return

                if path.startswith("/api/fixed/complete/"):
                    fixed_id = unquote(path.removeprefix("/api/fixed/complete/")).strip()
                    if not fixed_id:
                        self._send_json(400, {"error": "Fixed expense ID is required."})
                        return
                    payload = self._read_json_body()
                    try:
                        result = store.complete_fixed(fixed_id, payload)
                    except LookupError as exc:
                        self._send_json(404, {"error": str(exc)})
                        return
                    self._send_json(200, result)
                    return

                if path.startswith("/api/fixed/uncomplete/"):
                    fixed_id = unquote(path.removeprefix("/api/fixed/uncomplete/")).strip()
                    if not fixed_id:
                        self._send_json(400, {"error": "Fixed expense ID is required."})
                        return
                    payload = self._read_json_body()
                    try:
                        result = store.uncomplete_fixed(fixed_id, payload)
                    except LookupError as exc:
                        self._send_json(404, {"error": str(exc)})
                        return
                    self._send_json(200, result)
                    return

                if path.startswith("/api/debts/payments/"):
                    debt_id = unquote(path.removeprefix("/api/debts/payments/")).strip()
                    if not debt_id:
                        self._send_json(400, {"error": "Loan ID is required."})
                        return
                    payload = self._read_json_body()
                    try:
                        result = store.add_debt_payment(debt_id, payload)
                    except LookupError as exc:
                        self._send_json(404, {"error": str(exc)})
                        return
                    self._send_json(201, result)
                    return

                if path.startswith("/api/debts/update/"):
                    debt_id = unquote(path.removeprefix("/api/debts/update/")).strip()
                    if not debt_id:
                        self._send_json(400, {"error": "Loan ID is required."})
                        return
                    payload = self._read_json_body()
                    try:
                        result = store.update_debt(debt_id, payload)
                    except LookupError as exc:
                        self._send_json(404, {"error": str(exc)})
                        return
                    self._send_json(200, result)
                    return
            except json.JSONDecodeError:
                self._send_json(400, {"error": "Invalid JSON payload."})
                return
            except ValueError as exc:
                self._send_json(400, {"error": str(exc)})
                return
            except (OSError, csv.Error) as exc:
                self._send_json(500, {"error": f"File error: {exc}"})
                return

            self._send_json(404, {"error": "Endpoint not found."})

        def do_DELETE(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path

            try:
                if path.startswith("/api/debts/payments/"):
                    payment_id = unquote(path.removeprefix("/api/debts/payments/")).strip()
                    if not payment_id:
                        self._send_json(400, {"error": "Payment ID is required."})
                        return
                    try:
                        result = store.delete_debt_payment(payment_id)
                    except LookupError as exc:
                        self._send_json(404, {"error": str(exc)})
                        return
                    self._send_json(200, result)
                    return

                if path.startswith("/api/debts/"):
                    debt_id = unquote(path.removeprefix("/api/debts/")).strip()
                    if not debt_id:
                        self._send_json(400, {"error": "Loan ID is required."})
                        return
                    try:
                        result = store.delete_debt(debt_id)
                    except LookupError as exc:
                        self._send_json(404, {"error": str(exc)})
                        return
                    self._send_json(200, result)
                    return

                if path.startswith("/api/wishlist/"):
                    item_id = unquote(path.removeprefix("/api/wishlist/")).strip()
                    if not item_id:
                        self._send_json(400, {"error": "Wishlist item ID is required."})
                        return
                    try:
                        result = store.delete_wishlist_item(item_id)
                    except LookupError as exc:
                        self._send_json(404, {"error": str(exc)})
                        return
                    self._send_json(200, result)
                    return

                if path.startswith("/api/assets/"):
                    asset_id = unquote(path.removeprefix("/api/assets/")).strip()
                    if not asset_id:
                        self._send_json(400, {"error": "Asset ID is required."})
                        return
                    try:
                        result = store.delete_asset(asset_id)
                    except LookupError as exc:
                        self._send_json(404, {"error": str(exc)})
                        return
                    self._send_json(200, result)
                    return

                if path.startswith("/api/fixed/"):
                    fixed_id = unquote(path.removeprefix("/api/fixed/")).strip()
                    if not fixed_id:
                        self._send_json(400, {"error": "Fixed expense ID is required."})
                        return
                    qs = parse_qs(parsed.query)
                    month_param = qs.get("month", [""])[0]
                    try:
                        result = store.delete_fixed(fixed_id, month_param)
                    except LookupError as exc:
                        self._send_json(404, {"error": str(exc)})
                        return
                    except ValueError as exc:
                        self._send_json(400, {"error": str(exc)})
                        return
                    self._send_json(200, result)
                    return

                if path == "/api/deleted":
                    cleared = store.clear_deleted()
                    self._send_json(200, {"cleared": cleared, **store.get_summary()})
                    return

                if path.startswith("/api/transactions/month/"):
                    month_key = unquote(path.removeprefix("/api/transactions/month/")).strip()
                    try:
                        removed, skipped_loan, skipped_fixed = store.delete_month(month_key)
                    except ValueError as exc:
                        self._send_json(400, {"error": str(exc)})
                        return
                    if not removed:
                        parts: list[str] = []
                        pages: list[str] = []
                        if skipped_loan > 0:
                            parts.append(
                                f"{skipped_loan} linked loan {('payment' if skipped_loan == 1 else 'payments')}"
                            )
                            pages.append("Debt")
                        if skipped_fixed > 0:
                            parts.append(
                                f"{skipped_fixed} linked fixed {('expense' if skipped_fixed == 1 else 'expenses')}"
                            )
                            pages.append("Fixed Expenses")
                        if parts:
                            self._send_json(
                                400,
                                {
                                    "error": (
                                        f"Only {' and '.join(parts)} remain in {month_key}. "
                                        f"Manage them on the {' / '.join(pages)} page so records stay in sync."
                                    )
                                },
                            )
                            return
                        self._send_json(404, {"error": f"No entries found for {month_key}."})
                        return
                    self._send_json(
                        200,
                        {
                            "deleted_count": len(removed),
                            "skipped_loan_payments": skipped_loan,
                            "skipped_fixed_expenses": skipped_fixed,
                            "month": month_key,
                            **store.get_summary(),
                        },
                    )
                    return

                if path.startswith("/api/transactions/"):
                    tx_id = unquote(path.removeprefix("/api/transactions/")).strip()
                    if not tx_id:
                        self._send_json(400, {"error": "Transaction ID is required."})
                        return
                    try:
                        deleted = store.delete(tx_id)
                    except ValueError as exc:
                        self._send_json(400, {"error": str(exc)})
                        return
                    if deleted is None:
                        self._send_json(404, {"error": "Transaction not found."})
                        return
                    self._send_json(200, {"deleted_entry": deleted, **store.get_summary()})
                    return
            except (OSError, csv.Error) as exc:
                self._send_json(500, {"error": f"File error: {exc}"})
                return

            self._send_json(404, {"error": "Endpoint not found."})

    return TrackerHandler


def main() -> None:
    parser = argparse.ArgumentParser(description="Simple CSV-backed Expense Tracker")
    parser.add_argument(
        "--csv",
        default=str(BASE_DIR / "transactions.csv"),
        help="Path to the CSV file used as backend (default: ./transactions.csv)",
    )
    parser.add_argument("--host", default="127.0.0.1", help="Host to bind to")
    parser.add_argument("--port", type=int, default=8000, help="Port to listen on")
    args = parser.parse_args()

    store = CSVStore(Path(args.csv))
    server = ThreadingHTTPServer((args.host, args.port), make_handler(store))
    print(f"Expense Tracker running at http://{args.host}:{args.port}")
    print(f"Connected CSV backend: {store.csv_path}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down...")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
