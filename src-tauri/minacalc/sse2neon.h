// The four SSE functions MinaCalc uses (fastsqrt in MinaCalc/PatternModHelpers.h), in plain C++ for
// processors without them: PatternModHelpers.h includes a "sse2neon.h" on ARM (Apple Silicon).
// Fumen's own, not the sse2neon library. x86 estimates the root to about 0.04 %, here it's exact.
#pragma once
#include <cmath>

struct FumenM128
{
	float x;
};

inline FumenM128
_mm_load_ss(const float* p)
{
	return { *p };
}

inline void
_mm_store_ss(float* p, FumenM128 a)
{
	*p = a.x;
}

inline FumenM128
_mm_mul_ss(FumenM128 a, FumenM128 b)
{
	return { a.x * b.x };
}

inline FumenM128
_mm_rsqrt_ss(FumenM128 a)
{
	return { 1.F / std::sqrt(a.x) };
}
