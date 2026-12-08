import base64
import hashlib
import hmac
import logging
import secrets
from datetime import UTC, datetime

from cryptography.fernet import Fernet, InvalidToken
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.models.user import Session, User

logger = logging.getLogger(__name__)


def _build_fernet() -> Fernet:
    raw_key = settings.encryption_key.strip()
    if raw_key:
        try:
            return Fernet(raw_key.encode("utf-8"))
        except ValueError:
            derived = base64.urlsafe_b64encode(hashlib.sha256(raw_key.encode("utf-8")).digest())
            return Fernet(derived)

    if settings.is_production:
        raise RuntimeError("ENCRYPTION_KEY must be set in production")

    logger.warning("ENCRYPTION_KEY not set; deriving development key from SECRET_KEY")
    dev_derived = base64.urlsafe_b64encode(
        hashlib.sha256(settings.secret_key.encode("utf-8")).digest()
    )
    return Fernet(dev_derived)


def encrypt_secret(plaintext: str) -> str:
    """Encrypt a sensitive token with Fernet authenticated encryption."""
    return _build_fernet().encrypt(plaintext.encode("utf-8")).decode("utf-8")


def decrypt_secret(ciphertext: str) -> str:
    """Decrypt a Fernet-encrypted token."""
    try:
        return _build_fernet().decrypt(ciphertext.encode("utf-8")).decode("utf-8")
    except InvalidToken as exc:
        raise ValueError("Unable to decrypt stored secret") from exc


def generate_session_token() -> str:
    """Generate a high-entropy URL-safe session token."""
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    """Hash a session token with SHA-256 before storing or querying."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def verify_github_signature(payload: bytes, signature_header: str | None, secret: str) -> bool:
    """Verify GitHub X-Hub-Signature-256 HMAC SHA-256 header in constant time."""
    if not secret or not signature_header or not signature_header.startswith("sha256="):
        return False
    expected = "sha256=" + hmac.new(secret.encode("utf-8"), payload, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature_header)


def _extract_session_token(request: Request) -> str | None:
    cookie_token = request.cookies.get(settings.session_cookie_name)
    if cookie_token:
        return cookie_token
    auth_header = request.headers.get("Authorization", "")
    if auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip() or None
    return None


async def get_optional_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> User | None:
    """Return the authenticated user if a valid session token is present, else None."""
    raw_token = _extract_session_token(request)
    if not raw_token:
        return None

    token_digest = hash_token(raw_token)
    now = datetime.now(UTC)

    stmt = (
        select(User)
        .join(Session, Session.user_id == User.id)
        .where(Session.token_hash == token_digest)
        .where(Session.expires_at > now)
    )
    result = await db.execute(stmt)
    return result.scalar_one_or_none()


async def get_current_user(
    user: User | None = Depends(get_optional_user),
) -> User:
    """Require an authenticated user or raise 401 Unauthorized."""
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )
    return user
