"""Async Canvas LMS client built on Home Assistant's shared HTTP session.

Endpoints used, from the public Canvas REST API:
GET /api/v1/users/self
GET /api/v1/users/self/observees
GET /api/v1/users/:user_id/courses?include[]=total_scores
GET /api/v1/users/:user_id/enrollments?type[]=StudentEnrollment&state[]=active
GET /api/v1/courses/:course_id/assignments
GET /api/v1/courses/:course_id/students/submissions?include[]=submission_comments&include[]=assignment
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any
from urllib.parse import parse_qsl, urlparse

_LOGGER = logging.getLogger(__name__)

ERR_BAD_URL = "bad_url"
ERR_UNREACHABLE = "unreachable"
ERR_BAD_TOKEN = "bad_token"
ERR_FORBIDDEN = "forbidden"
ERR_RATE_LIMIT = "rate_limit"
ERR_UNEXPECTED = "unexpected"


class CanvasRequestError(Exception):
    """A Canvas call failed with a code the setup flow can show."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def normalize_school_url(raw: str | None) -> str:
    """Turn a pasted Canvas address into https://host."""
    text = str(raw or "").strip()
    if not text:
        raise CanvasRequestError(ERR_BAD_URL)
    if "://" not in text:
        text = "https://" + text
    parsed = urlparse(text)
    host = (parsed.hostname or "").lower().strip(".")
    if parsed.scheme not in {"http", "https"} or not host:
        raise CanvasRequestError(ERR_BAD_URL)
    if host != "localhost" and "." not in host:
        raise CanvasRequestError(ERR_BAD_URL)
    if parsed.port and parsed.port not in {80, 443}:
        return f"https://{host}:{parsed.port}"
    return f"https://{host}"


def account_key(school_url: str, account_id: str | int) -> str:
    """Stable id for one login on one school site."""
    host = normalize_school_url(school_url).removeprefix("https://")
    return f"{host}:{account_id}"


def next_page_url(link_header: str | None) -> str | None:
    """Read the next page from a Canvas Link header."""
    if not link_header:
        return None
    for chunk in link_header.split(","):
        piece = chunk.strip()
        if "rel=\"next\"" not in piece and "rel=next" not in piece:
            continue
        left = piece.find("<")
        right = piece.find(">", left + 1)
        if left != -1 and right != -1:
            return piece[left + 1 : right]
    return None


def classify_status(status: int, body_text: str = "") -> str:
    """Map a Canvas HTTP status to a setup error code."""
    lowered = body_text.lower()
    if status == 429 or (status == 403 and "rate limit" in lowered):
        return ERR_RATE_LIMIT
    if status == 401:
        return ERR_BAD_TOKEN
    if status in {403, 404}:
        return ERR_FORBIDDEN
    if status >= 500:
        return ERR_UNREACHABLE
    return ERR_UNEXPECTED


class CanvasApi:
    """GET-only Canvas client. The access token is never logged."""

    def __init__(self, school_url: str, access_token: str, session=None, request=None) -> None:
        self.school_url = normalize_school_url(school_url)
        self._token = str(access_token or "").strip()
        if not self._token:
            raise CanvasRequestError(ERR_BAD_TOKEN)
        self._session = session
        self._request = request

    async def current_user(self) -> dict[str, Any]:
        payload = await self._json("/api/v1/users/self")
        if not isinstance(payload, dict) or payload.get("id") in (None, ""):
            raise CanvasRequestError(ERR_UNEXPECTED)
        return payload

    async def observees(self) -> list[dict[str, Any]]:
        rows = await self._pages("/api/v1/users/self/observees")
        return [row for row in rows if isinstance(row, dict) and row.get("id") not in (None, "")]

    async def courses_for(self, user_id: str | int) -> list[dict[str, Any]]:
        params = {"enrollment_state": "active", "include[]": "total_scores", "per_page": "50"}
        try:
            rows = await self._pages(f"/api/v1/users/{user_id}/courses", params)
        except CanvasRequestError as err:
            if err.code != ERR_FORBIDDEN:
                raise
            rows = await self._pages("/api/v1/courses", params)
        courses = []
        for row in rows:
            if not isinstance(row, dict) or row.get("id") in (None, ""):
                continue
            course = dict(row)
            course["student_id"] = str(user_id)
            courses.append(course)
        return courses

    async def enrollments_for(self, user_id: str | int) -> list[dict[str, Any]]:
        """Fetch active student enrollments with current grades; empty list if forbidden."""
        try:
            rows = await self._pages(
                f"/api/v1/users/{user_id}/enrollments",
                {
                    "type[]": "StudentEnrollment",
                    "state[]": "active",
                    "per_page": "50",
                },
            )
        except CanvasRequestError as err:
            if err.code == ERR_FORBIDDEN:
                _LOGGER.debug("Enrollments endpoint not accessible for user %s; using course scores", user_id)
                return []
            raise
        return [row for row in rows if isinstance(row, dict)]

    async def assignments_for(self, course_id: str | int) -> list[dict[str, Any]]:
        rows = await self._pages(
            f"/api/v1/courses/{course_id}/assignments",
            {"per_page": "50", "order_by": "due_at"},
        )
        return [row for row in rows if isinstance(row, dict) and row.get("id") not in (None, "")]

    async def submissions_for(self, course_id: str | int, student_id: str | int) -> list[dict[str, Any]]:
        rows = await self._pages(
            f"/api/v1/courses/{course_id}/students/submissions",
            {
                "student_ids[]": str(student_id),
                # "assignment" embeds each submission's assignment (name, points,
                # due date, link), so graded or missing work outside the homework
                # window still has its title and points.
                "include[]": ["submission_comments", "assignment"],
                "per_page": "50",
            },
        )
        return [row for row in rows if isinstance(row, dict)]

    async def _pages(self, path: str, params: Any = None) -> list[Any]:
        collected: list[Any] = []
        next_path: str | None = path
        next_params = params
        while next_path:
            payload, link = await self._json(next_path, next_params, include_link=True)
            if isinstance(payload, list):
                collected.extend(payload)
            elif payload is not None:
                raise CanvasRequestError(ERR_UNEXPECTED)
            next_url = next_page_url(link)
            next_path = None
            next_params = None
            if next_url:
                parsed = urlparse(next_url)
                next_path = parsed.path
                # Keep repeated keys such as include[]=a&include[]=b on later pages.
                pairs = parse_qsl(parsed.query, keep_blank_values=True)
                keys = [key for key, _value in pairs]
                if len(keys) != len(set(keys)):
                    next_params = pairs
                else:
                    next_params = dict(pairs)
        return collected

    async def _json(self, path: str, params: dict[str, str] | None = None, include_link: bool = False):
        status, payload, link, body_text = await self._get_with_retry(path, params)
        if status >= 400:
            _LOGGER.debug("Canvas returned HTTP %s for %s", status, path.split("?", 1)[0])
            raise CanvasRequestError(classify_status(status, body_text))
        if include_link:
            return payload, link
        return payload

    async def _get_with_retry(self, path: str, params: dict[str, str] | None):
        delay = 1.0
        last = (0, None, None, "")
        for attempt in range(4):
            last = await self._get(path, params)
            status, _payload, _link, body_text = last
            if classify_status(status, body_text) != ERR_RATE_LIMIT or attempt == 3:
                return last
            _LOGGER.debug("Canvas rate limit hit; waiting %.1fs before retry", delay)
            await asyncio.sleep(delay)
            delay *= 2
        return last

    async def _get(self, path: str, params: dict[str, str] | None):
        headers = {
            "Authorization": f"Bearer {self._token}",
            "Accept": "application/json",
        }
        if self._request is not None:
            return await self._request(path, params, headers)
        if self._session is None:
            raise CanvasRequestError(ERR_UNREACHABLE)
        url = path if path.startswith("http") else f"{self.school_url}{path}"
        try:
            async with self._session.get(url, params=params, headers=headers) as response:
                body_text = await response.text()
                try:
                    payload = await response.json(content_type=None)
                except Exception:  # pylint: disable=broad-except
                    payload = None
                return response.status, payload, response.headers.get("Link"), body_text
        except CanvasRequestError:
            raise
        except Exception as err:  # pylint: disable=broad-except
            _LOGGER.debug("Canvas request failed: %s", type(err).__name__)
            raise CanvasRequestError(ERR_UNREACHABLE) from err
