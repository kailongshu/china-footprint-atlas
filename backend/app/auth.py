import base64
import hashlib
import hmac
import json
import time
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .config import settings

bearer_scheme = HTTPBearer(auto_error=False)


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_access_token() -> tuple[str, int]:
    now = int(time.time())
    exp = now + settings.TOKEN_EXPIRE_HOURS * 3600
    header = _b64url_encode(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    payload = _b64url_encode(json.dumps({"sub": "admin", "iat": now, "exp": exp}, separators=(",", ":")).encode())
    signing_input = f"{header}.{payload}".encode("ascii")
    sig = hmac.new(settings.TOKEN_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest()
    token = f"{header}.{payload}.{_b64url_encode(sig)}"
    return token, exp


def verify_access_token(token: str) -> bool:
    try:
        parts = token.split(".")
        if len(parts) != 3:
            return False
        header_b64, payload_b64, sig_b64 = parts
        signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
        expected_sig = hmac.new(
            settings.TOKEN_SECRET.encode("utf-8"), signing_input, hashlib.sha256
        ).digest()
        provided_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(expected_sig, provided_sig):
            return False
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if payload.get("sub") != "admin":
            return False
        if int(payload.get("exp", 0)) < int(time.time()):
            return False
        return True
    except Exception:
        return False


def verify_password(plain_password: str) -> bool:
    return hmac.compare_digest(plain_password, settings.ADMIN_PASSWORD)


async def require_admin(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> str:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="需要管理员登录才能执行编辑操作",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if not verify_access_token(credentials.credentials):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="登录凭证无效或已过期，请重新登录",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return "admin"
