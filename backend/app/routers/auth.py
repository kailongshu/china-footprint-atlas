from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials

from ..auth import bearer_scheme, create_access_token, verify_access_token, verify_password
from ..schemas import AuthStatusResponse, LoginRequest, LoginResponse

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/login", response_model=LoginResponse)
async def login(payload: LoginRequest):
    if not verify_password(payload.password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="管理员密码错误",
        )
    token, exp = create_access_token()
    return LoginResponse(token=token, expires_at=exp)


@router.get("/verify", response_model=AuthStatusResponse)
async def verify(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
):
    if credentials is None or credentials.scheme.lower() != "bearer":
        return AuthStatusResponse(authenticated=False)
    return AuthStatusResponse(authenticated=verify_access_token(credentials.credentials))
