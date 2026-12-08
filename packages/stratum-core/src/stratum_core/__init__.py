"""Shared STRATUM data model utilities."""

from .ids import EntityId, make_entity_id, parse_entity_id
from .paths import repo_root
from .integrity import CatalogReport, catalog_index, check_catalog
from .validation import SchemaValidationError, schema_errors, validate, validate_catalog

__all__ = [
    "CatalogReport",
    "catalog_index",
    "check_catalog",
    "schema_errors",
    "EntityId",
    "SchemaValidationError",
    "make_entity_id",
    "parse_entity_id",
    "repo_root",
    "validate",
    "validate_catalog",
]
