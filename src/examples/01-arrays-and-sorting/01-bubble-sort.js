// Bubble sort — classic O(n^2) comparison sort.
// Watch the array tiles activate as neighbours are compared and swapped.

// `novis` keeps this plumbing helper out of the visualization; it still runs
// normally.
novis function swap(items, left, right) {
  let temp = items[left];
  items[left] = items[right];
  items[right] = temp;
}

class BubbleSort {
  constructor(items) {
    this.items = [];
    for (let index = 0; index < items.length; index++) {
      this.items.push(items[index]);
    }
    this.swaps = 0;
    this.compares = 0;
  }

  sort() {
    let length = this.items.length;
    for (let pass = 0; pass < length - 1; pass++) {
      let swapped = false;
      for (let index = 0; index < length - 1 - pass; index++) {
        focus this.items[index]
        focus this.items[index + 1]
        this.compares++;
        if (this.items[index] > this.items[index + 1]) {
          swap(this.items, index, index + 1);
          this.swaps++;
          swapped = true;
        }
        nofocus this.items[index]
        nofocus this.items[index + 1]
      }
      if (swapped === false) {
        break;
      }
    }
    return this.items;
  }
}

let vis numbers = [];
let vis source = [7, 2, 9, 4, 1, 8, 3];
for (let index = 0; index < source.length; index++) {
  numbers.push(source[index]);
}

let vis sorter = new BubbleSort(numbers);
let vis sorted = sorter.sort();
console.log(sorted);
console.log("swaps", sorter.swaps, "compares", sorter.compares);
