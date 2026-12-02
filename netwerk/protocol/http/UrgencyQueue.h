/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

#ifndef mozilla_net_UrgencyQueue_h
#define mozilla_net_UrgencyQueue_h

#include <algorithm>
#include <utility>

#include "mozilla/Array.h"
#include "mozilla/Queue.h"

namespace mozilla::net {

// RFC 9218 default urgency.
inline constexpr uint8_t kDefaultUrgency = 3;

// Queue that pops elements in order of RFC 9218 urgency (0 is most urgent) and
// in FIFO order within one urgency.
template <typename T>
class UrgencyQueue final {
 public:
  static constexpr uint8_t kUrgencyLevels = 8;

  void Push(uint8_t aUrgency, T aElement) {
    mBuckets[std::min<uint8_t>(aUrgency, kUrgencyLevels - 1)].Push(
        std::move(aElement));
  }

  // Returns a default-constructed T when empty.
  T Pop() {
    for (auto& bucket : mBuckets) {
      if (!bucket.IsEmpty()) {
        return bucket.Pop();
      }
    }
    return T();
  }

  bool IsEmpty() const {
    return std::all_of(mBuckets.begin(), mBuckets.end(),
                       [](const auto& aBucket) { return aBucket.IsEmpty(); });
  }

  size_t Count() const {
    size_t count = 0;
    for (const auto& bucket : mBuckets) {
      count += bucket.Count();
    }
    return count;
  }

  template <typename Pred>
  void RemoveIf(Pred aPred) {
    for (auto& bucket : mBuckets) {
      size_t count = bucket.Count();
      for (size_t i = 0; i < count; ++i) {
        T element = bucket.Pop();
        if (!aPred(element)) {
          bucket.Push(std::move(element));
        }
      }
    }
  }

 private:
  Array<Queue<T>, kUrgencyLevels> mBuckets;
};

}  // namespace mozilla::net

#endif  // mozilla_net_UrgencyQueue_h
