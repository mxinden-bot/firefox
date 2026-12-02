/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

#include "UrgencyQueue.h"
#include "gtest/gtest.h"

using mozilla::net::UrgencyQueue;

TEST(TestUrgencyQueue, PopsByUrgencyThenFifo)
{
  UrgencyQueue<int> queue;
  EXPECT_TRUE(queue.IsEmpty());

  queue.Push(4, 1);
  queue.Push(6, 2);
  queue.Push(2, 3);
  queue.Push(4, 4);
  queue.Push(200, 5);
  EXPECT_EQ(queue.Count(), 5u);

  EXPECT_EQ(queue.Pop(), 3);
  EXPECT_EQ(queue.Pop(), 1);
  EXPECT_EQ(queue.Pop(), 4);
  EXPECT_EQ(queue.Pop(), 2);
  EXPECT_EQ(queue.Pop(), 5);
  EXPECT_TRUE(queue.IsEmpty());
  EXPECT_EQ(queue.Pop(), 0);
}

TEST(TestUrgencyQueue, RemoveIfKeepsOrder)
{
  UrgencyQueue<int> queue;
  queue.Push(3, 1);
  queue.Push(3, 2);
  queue.Push(1, 3);
  queue.Push(3, 4);

  queue.RemoveIf([](int aValue) { return aValue == 2 || aValue == 3; });

  EXPECT_EQ(queue.Count(), 2u);
  EXPECT_EQ(queue.Pop(), 1);
  EXPECT_EQ(queue.Pop(), 4);
  EXPECT_TRUE(queue.IsEmpty());
}
