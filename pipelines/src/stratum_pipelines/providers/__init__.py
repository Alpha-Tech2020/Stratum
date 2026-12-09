"""Provider adapters: how to address and parse each upstream service.

An adapter knows a provider's URLs and response format and nothing about STRATUM's
outputs; pipelines combine an adapter with ``Pins`` (versioned, hash-checked retrieval),
``Crosswalk`` (entity matching) and the series/event writers. Adapters are pure apart
from URL construction, so their parsers are unit-tested with synthetic fixtures."""
