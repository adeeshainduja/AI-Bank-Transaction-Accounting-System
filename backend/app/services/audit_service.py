import csv
import io
import json
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional
from sqlalchemy import select, func, or_, and_, cast, String, case
from sqlalchemy.orm import Session
from app.models.audit_log import AuditLog
from app.models.user import User
from app.models.company import Company

SENSITIVE_KEYS = {"password", "token", "jwt", "key", "secret", "refresh", "api_key", "pdf_password"}


def _sanitize_val(val: Any) -> Any:
    if isinstance(val, dict):
        clean = {}
        for k, v in val.items():
            if any(s in k.lower() for s in SENSITIVE_KEYS):
                clean[k] = "[REDACTED]"
            elif isinstance(v, (dict, list)):
                clean[k] = _sanitize_val(v)
            else:
                clean[k] = v
        return clean
    elif isinstance(val, list):
        return [_sanitize_val(item) for item in val]
    return val


class AuditService:
    EXPORT_HEADERS = [
        "Timestamp",
        "Severity",
        "Source",
        "Event Code",
        "Actor",
        "Actor Email",
        "Entity",
        "Entity ID",
        "Description",
        "Company",
        "IP / Origin",
        "Metadata",
    ]

    @staticmethod
    def compute_severity(action: str, entity_type: str = "") -> str:
        act = (action or "").upper()
        ent = (entity_type or "").upper()
        if any(k in act for k in ("FAIL", "ERROR", "DELETE", "DEACTIVATE", "REJECT", "SUSPEND")):
            return "Error"
        if any(k in act for k in ("WARN", "FLAG")):
            return "Warning"
        if any(k in act for k in ("LOGIN", "AUTH", "SECURITY", "PASSWORD", "MFA", "PERMISSION", "ROLE")) or ent == "USER":
            return "Security"
        if any(k in act for k in ("CREATE", "CONFIRM", "MATCH", "SUCCESS", "APPROVE")):
            return "Success"
        return "Info"

    @staticmethod
    def log_event(
        db: Session,
        company_id: int,
        entity_type: str,
        entity_id: int,
        action: str,
        old_value: Optional[Any] = None,
        new_value: Optional[Any] = None,
        user_id: Optional[int] = None,
        actor_id: Optional[int] = None,
        ai_or_user: str = "USER",
    ) -> AuditLog:
        """Create an append-only audit trail record."""
        effective_user_id = user_id if user_id is not None else actor_id
        audit_entry = AuditLog(
            company_id=company_id,
            user_id=effective_user_id,
            entity_type=entity_type,
            entity_id=entity_id,
            action=action,
            old_value=old_value,
            new_value=new_value,
            ai_or_user=ai_or_user,
        )
        db.add(audit_entry)
        db.commit()
        db.refresh(audit_entry)
        return audit_entry

    @classmethod
    def _apply_filters(
        cls,
        query,
        company_id: Optional[int] = None,
        actor: Optional[str] = None,
        category: Optional[str] = None,
        entity_type: Optional[str] = None,
        severity: Optional[str] = None,
        source: Optional[str] = None,
        search: Optional[str] = None,
        chip: Optional[str] = None,
        date_range: Optional[str] = None,
        start_date: Optional[str] = None,
        end_date: Optional[str] = None,
    ):
        if company_id is not None:
            query = query.where(AuditLog.company_id == company_id)

        target_entity = entity_type or category
        if target_entity and target_entity != "all":
            query = query.where(AuditLog.entity_type.ilike(f"%{target_entity}%"))

        if source and source != "all":
            query = query.where(AuditLog.ai_or_user == source.upper())

        if severity and severity != "all":
            sev_up = severity.upper()
            if "ERROR" in sev_up:
                query = query.where(
                    or_(
                        AuditLog.action.ilike("%FAIL%"),
                        AuditLog.action.ilike("%ERROR%"),
                        AuditLog.action.ilike("%DELETE%"),
                        AuditLog.action.ilike("%DEACTIVATE%"),
                    )
                )
            elif "WARN" in sev_up:
                query = query.where(AuditLog.action.ilike("%WARN%"))
            elif "SECURITY" in sev_up:
                query = query.where(
                    or_(
                        AuditLog.action.ilike("%LOGIN%"),
                        AuditLog.action.ilike("%AUTH%"),
                        AuditLog.action.ilike("%SECURITY%"),
                        AuditLog.action.ilike("%PASSWORD%"),
                        AuditLog.action.ilike("%ROLE%"),
                        AuditLog.action.ilike("%PERMISSION%"),
                        AuditLog.entity_type.ilike("%User%"),
                    )
                )
            elif "SUCCESS" in sev_up:
                query = query.where(
                    or_(
                        AuditLog.action.ilike("%CREATE%"),
                        AuditLog.action.ilike("%CONFIRM%"),
                        AuditLog.action.ilike("%MATCH%"),
                        AuditLog.action.ilike("%SUCCESS%"),
                    )
                )

        if actor and actor != "all":
            if actor == "System":
                query = query.where(AuditLog.ai_or_user == "SYSTEM")
            elif actor in ("AI Engine", "AI Classifier", "AI"):
                query = query.where(AuditLog.ai_or_user == "AI")
            elif actor == "Rule Engine":
                query = query.where(or_(AuditLog.ai_or_user == "RULE", AuditLog.action.ilike("%RULE%")))
            elif actor == "Statement Parser":
                query = query.where(or_(AuditLog.ai_or_user == "PARSER", AuditLog.action.ilike("%PARSER%"), AuditLog.action.ilike("%IMPORT%")))
            elif actor == "Admin":
                admin_user_subq = select(User.id).where(or_(User.role == "super_admin", User.role == "admin", User.is_super_admin.is_(True)))
                query = query.where(AuditLog.user_id.in_(admin_user_subq))
            elif actor.isdigit():
                query = query.where(AuditLog.user_id == int(actor))
            else:
                user_match_subq = select(User.id).where(User.name.ilike(f"%{actor}%"))
                query = query.where(AuditLog.user_id.in_(user_match_subq))

        # Chip filters
        if chip and chip != "all":
            if chip == "classification":
                query = query.where(
                    or_(
                        AuditLog.entity_type.in_(["Classification", "Rule", "Classification Rule"]),
                        AuditLog.action.ilike("%CLASSIF%"),
                    )
                )
            elif chip == "user-confirmations":
                query = query.where(and_(AuditLog.ai_or_user == "USER", AuditLog.action.ilike("%CONFIRM%")))
            elif chip == "rule-changes":
                query = query.where(or_(AuditLog.entity_type.ilike("%Rule%"), AuditLog.action.ilike("%RULE%")))
            elif chip == "import-events":
                query = query.where(or_(AuditLog.entity_type.ilike("%Import%"), AuditLog.action.ilike("%IMPORT%"), AuditLog.action.ilike("%UPLOAD%")))
            elif chip == "security":
                query = query.where(
                    or_(
                        AuditLog.action.ilike("%LOGIN%"),
                        AuditLog.action.ilike("%AUTH%"),
                        AuditLog.action.ilike("%SECURITY%"),
                        AuditLog.action.ilike("%PASSWORD%"),
                        AuditLog.action.ilike("%ROLE%"),
                        AuditLog.entity_type.ilike("%User%"),
                    )
                )
            elif chip == "warnings":
                query = query.where(AuditLog.action.ilike("%WARN%"))
            elif chip == "errors":
                query = query.where(
                    or_(
                        AuditLog.action.ilike("%FAIL%"),
                        AuditLog.action.ilike("%ERROR%"),
                        AuditLog.action.ilike("%DELETE%"),
                        AuditLog.action.ilike("%DEACTIVATE%"),
                    )
                )
            elif chip == "today":
                today_start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
                query = query.where(AuditLog.timestamp >= today_start)

        # Date range
        now_utc = datetime.now(timezone.utc)
        if date_range and date_range != "all":
            if date_range == "today":
                query = query.where(AuditLog.timestamp >= now_utc.replace(hour=0, minute=0, second=0, microsecond=0))
            elif date_range == "yesterday":
                today_start = now_utc.replace(hour=0, minute=0, second=0, microsecond=0)
                yesterday_start = today_start - timedelta(days=1)
                query = query.where(and_(AuditLog.timestamp >= yesterday_start, AuditLog.timestamp < today_start))
            elif date_range == "7days":
                query = query.where(AuditLog.timestamp >= (now_utc - timedelta(days=7)))
            elif date_range == "30days":
                query = query.where(AuditLog.timestamp >= (now_utc - timedelta(days=30)))
            elif date_range == "month":
                month_start = now_utc.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
                query = query.where(AuditLog.timestamp >= month_start)

        if start_date:
            try:
                sd = datetime.fromisoformat(start_date)
                query = query.where(AuditLog.timestamp >= sd)
            except Exception:
                pass

        if end_date:
            try:
                ed = datetime.fromisoformat(end_date)
                query = query.where(AuditLog.timestamp <= ed)
            except Exception:
                pass

        if search:
            term = f"%{search.strip().lower()}%"
            matched_users = select(User.id).where(or_(User.name.ilike(term), User.email.ilike(term)))
            matched_comps = select(Company.id).where(Company.name.ilike(term))
            query = query.where(
                or_(
                    func.lower(AuditLog.action).like(term),
                    func.lower(AuditLog.entity_type).like(term),
                    cast(AuditLog.entity_id, String).like(term),
                    func.lower(AuditLog.ai_or_user).like(term),
                    AuditLog.user_id.in_(matched_users),
                    AuditLog.company_id.in_(matched_comps),
                )
            )

        return query

    @classmethod
    def list_audit_logs(
        cls,
        db: Session,
        company_id: Optional[int] = None,
        actor: Optional[str] = None,
        category: Optional[str] = None,
        entity_type: Optional[str] = None,
        severity: Optional[str] = None,
        source: Optional[str] = None,
        search: Optional[str] = None,
        chip: Optional[str] = None,
        date_range: Optional[str] = None,
        start_date: Optional[str] = None,
        end_date: Optional[str] = None,
        page: int = 1,
        page_size: int = 25,
    ) -> Dict[str, Any]:
        base_query = select(AuditLog)
        filtered_query = cls._apply_filters(
            base_query,
            company_id=company_id,
            actor=actor,
            category=category,
            entity_type=entity_type,
            severity=severity,
            source=source,
            search=search,
            chip=chip,
            date_range=date_range,
            start_date=start_date,
            end_date=end_date,
        )

        count_stmt = select(func.count()).select_from(filtered_query.subquery())
        total = db.scalar(count_stmt) or 0

        sorted_query = filtered_query.order_by(AuditLog.timestamp.desc(), AuditLog.id.desc())
        offset = (page - 1) * page_size
        paged_query = sorted_query.offset(offset).limit(page_size)
        logs = list(db.scalars(paged_query).all())

        total_pages = (total + page_size - 1) // page_size if total > 0 else 1

        items = []
        user_cache: Dict[int, Optional[User]] = {}
        company_cache: Dict[int, Optional[Company]] = {}

        for l in logs:
            user = None
            if l.user_id:
                if l.user_id not in user_cache:
                    user_cache[l.user_id] = db.get(User, l.user_id)
                user = user_cache[l.user_id]

            company = None
            if l.company_id:
                if l.company_id not in company_cache:
                    company_cache[l.company_id] = db.get(Company, l.company_id)
                company = company_cache[l.company_id]

            sev = cls.compute_severity(l.action, l.entity_type)
            u_name = user.name if user else ("AI Engine" if l.ai_or_user == "AI" else "System")
            u_email = user.email if user else None
            c_name = company.name if company else f"Company #{l.company_id}"

            items.append({
                "id": l.id,
                "company_id": l.company_id,
                "user_id": l.user_id,
                "entity_type": l.entity_type,
                "entity_id": l.entity_id,
                "action": l.action,
                "old_value": _sanitize_val(l.old_value),
                "new_value": _sanitize_val(l.new_value),
                "ai_or_user": l.ai_or_user,
                "timestamp": l.timestamp,
                "user_name": u_name,
                "user_email": u_email,
                "company_name": c_name,
                "severity": sev,
            })

        return {
            "items": items,
            "total": total,
            "page": page,
            "page_size": page_size,
            "total_pages": total_pages,
        }

    @classmethod
    def get_summary(cls, db: Session, company_id: Optional[int] = None) -> Dict[str, int]:
        now_utc = datetime.now(timezone.utc)
        today_start = now_utc.replace(hour=0, minute=0, second=0, microsecond=0)

        query = select(AuditLog)
        if company_id is not None:
            query = query.where(AuditLog.company_id == company_id)

        agg_stmt = (
            select(
                func.count().label("total"),
                func.coalesce(
                    func.sum(case((AuditLog.timestamp >= today_start, 1), else_=0)), 0
                ).label("today"),
                func.coalesce(
                    func.sum(case((AuditLog.ai_or_user == "USER", 1), else_=0)), 0
                ).label("user"),
                func.coalesce(
                    func.sum(case((AuditLog.ai_or_user != "USER", 1), else_=0)), 0
                ).label("system"),
                func.coalesce(
                    func.sum(
                        case(
                            (
                                or_(
                                    AuditLog.entity_type.in_(["Classification", "Rule", "Classification Rule"]),
                                    AuditLog.action.ilike("%CLASSIF%"),
                                ),
                                1,
                            ),
                            else_=0,
                        )
                    ),
                    0,
                ).label("classification"),
                func.coalesce(
                    func.sum(
                        case(
                            (
                                or_(
                                    AuditLog.action.ilike("%LOGIN%"),
                                    AuditLog.action.ilike("%AUTH%"),
                                    AuditLog.action.ilike("%SECURITY%"),
                                    AuditLog.action.ilike("%PASSWORD%"),
                                    AuditLog.action.ilike("%ROLE%"),
                                    AuditLog.entity_type.ilike("%User%"),
                                ),
                                1,
                            ),
                            else_=0,
                        )
                    ),
                    0,
                ).label("security"),
                func.coalesce(
                    func.sum(
                        case(
                            (
                                or_(
                                    AuditLog.action.ilike("%FAIL%"),
                                    AuditLog.action.ilike("%ERROR%"),
                                    AuditLog.action.ilike("%DELETE%"),
                                    AuditLog.action.ilike("%DEACTIVATE%"),
                                    AuditLog.action.ilike("%WARN%"),
                                ),
                                1,
                            ),
                            else_=0,
                        )
                    ),
                    0,
                ).label("errors"),
            )
            .select_from(query.subquery())
        )

        row = db.execute(agg_stmt).one()
        return {
            "today": int(row.today or 0),
            "user": int(row.user or 0),
            "system": int(row.system or 0),
            "classification": int(row.classification or 0),
            "security": int(row.security or 0),
            "errors": int(row.errors or 0),
        }

    @classmethod
    def _get_export_records(cls, db: Session, **kwargs) -> List[List[Any]]:
        base_query = select(AuditLog)
        filtered_query = cls._apply_filters(base_query, **kwargs)
        sorted_query = filtered_query.order_by(AuditLog.timestamp.desc(), AuditLog.id.desc())
        logs = list(db.scalars(sorted_query).all())

        user_cache: Dict[int, Optional[User]] = {}
        company_cache: Dict[int, Optional[Company]] = {}
        rows = []

        for l in logs:
            user = None
            if l.user_id:
                if l.user_id not in user_cache:
                    user_cache[l.user_id] = db.get(User, l.user_id)
                user = user_cache[l.user_id]

            company = None
            if l.company_id:
                if l.company_id not in company_cache:
                    company_cache[l.company_id] = db.get(Company, l.company_id)
                company = company_cache[l.company_id]

            sev = cls.compute_severity(l.action, l.entity_type)
            u_name = user.name if user else ("AI Engine" if l.ai_or_user == "AI" else "System")
            u_email = user.email if user else ""
            c_name = company.name if company else f"Company #{l.company_id}"
            time_str = l.timestamp.strftime("%Y-%m-%d %H:%M:%S") if l.timestamp else ""
            desc = f"{l.action} on {l.entity_type} #{l.entity_id}"

            safe_meta = {
                "before": _sanitize_val(l.old_value),
                "after": _sanitize_val(l.new_value),
            }
            meta_str = json.dumps(safe_meta, ensure_ascii=False) if (l.old_value or l.new_value) else ""

            rows.append([
                time_str,
                sev,
                l.ai_or_user,
                l.action,
                u_name,
                u_email,
                l.entity_type,
                f"#{l.entity_id}",
                desc,
                c_name,
                "Web App",
                meta_str,
            ])
        return rows

    @classmethod
    def export_csv(cls, db: Session, **kwargs) -> str:
        rows = cls._get_export_records(db, **kwargs)
        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow(cls.EXPORT_HEADERS)
        for row in rows:
            writer.writerow(row)
        return output.getvalue()

    @classmethod
    def export_xlsx(cls, db: Session, **kwargs) -> bytes:
        import openpyxl
        from openpyxl.styles import Font, PatternFill, Alignment

        rows = cls._get_export_records(db, **kwargs)
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Audit Log"

        header_font = Font(name="Arial", size=10, bold=True, color="FFFFFF")
        header_fill = PatternFill(start_color="111827", end_color="111827", fill_type="solid")
        ws.append(cls.EXPORT_HEADERS)

        for col_idx in range(1, len(cls.EXPORT_HEADERS) + 1):
            cell = ws.cell(row=1, column=col_idx)
            cell.font = header_font
            cell.fill = header_fill
            cell.alignment = Alignment(horizontal="center", vertical="center")

        data_font = Font(name="Arial", size=9)
        for r_idx, row in enumerate(rows, start=2):
            ws.append(row)
            for c_idx in range(1, len(row) + 1):
                cell = ws.cell(row=r_idx, column=c_idx)
                cell.font = data_font

        for col in ws.columns:
            max_len = max(len(str(cell.value or "")) for cell in col)
            col_letter = openpyxl.utils.get_column_letter(col[0].column)
            ws.column_dimensions[col_letter].width = min(max(max_len + 3, 12), 50)

        output = io.BytesIO()
        wb.save(output)
        return output.getvalue()
