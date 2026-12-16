public class Counter {
  int count = 1;
  int[] values = new int[3];
  { count++; }

  Counter() {
    values[0] = count;
  }

  public static void main(String[] args) {
    Counter c = new Counter();
    if (c.count > 1) {
      System.out.println(c.values[0]);
    }
  }
}
